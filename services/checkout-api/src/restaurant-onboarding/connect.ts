import { createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import Stripe from "stripe";
import type { IndividualActor, RestaurantConnectStatus } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
import type { RestaurantStripeConfiguration } from "./configuration";
import { activateExistingStore, inTransaction, registrationBy, type RegistrationRow } from "./repository";
import type { PlatformIntegrationService } from "../platform-integrations";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const integrationPath = (storeId: string) => `/operazioni/integrazioni?sede=${encodeURIComponent(storeId)}`;
const callbackPath = "/api/pilot/v1/pilot/restaurant-onboarding/connect/callback";

function connectStatus(account: Stripe.Account, previouslyReady: boolean): RestaurantConnectStatus {
  if (account.charges_enabled && account.payouts_enabled && account.capabilities?.card_payments === "active") return "ready";
  if (previouslyReady) return "restricted";
  if (account.requirements?.currently_due?.length || account.requirements?.past_due?.length) return "action_required";
  if (account.requirements?.pending_verification?.length || account.details_submitted) return "verifying";
  return "action_required";
}

async function saveAccount(connection: PoolClient, row: RegistrationRow, account: Stripe.Account) {
  if (row.connect_account_id && row.connect_account_id !== account.id) {
    throw new OrderingError("revision_conflict", "Questa sede è già associata a un altro conto Stripe.");
  }
  const status = connectStatus(account, row.connect_ready || row.connect_status === "restricted");
  try {
    await connection.query(`UPDATE pizzaos_restaurant_onboarding SET connect_account_id=$2,connect_status=$3,connect_ready=$4,
      oauth_state=NULL,oauth_expires_at=NULL WHERE id=$1`, [row.id, account.id, status, status === "ready"]);
    if (row.adopting_existing_store && !row.published_at && status === "ready") await activateExistingStore(connection, row.id);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      throw new OrderingError("revision_conflict", "Il conto Stripe è già associato a una pizzeria.");
    }
    throw error;
  }
}

export function createRestaurantConnect(pool: Pool, stripe: Stripe, configuration: RestaurantStripeConfiguration | undefined, integrations?: PlatformIntegrationService) {
  function configured() {
    if (!configuration) throw new OrderingError("service_unavailable", "Collegamento Stripe non disponibile.");
    return configuration;
  }

  return {
    async connect(actor: IndividualActor, storeId: string, mode: "new" | "existing") {
      const { adminOrigin, connectClientId } = configured();
      await integrations?.admit("stripe", `connect:${actor.id}:${storeId}:${mode}`);
      const path = `${adminOrigin}${integrationPath(storeId)}`;
      return inTransaction(pool, async connection => {
        const row = await registrationBy(connection, "store_id", storeId);
        if (!row?.provisioned || row.owner_id !== actor.id) throw new OrderingError("forbidden", "Solo il titolare può collegare Stripe.");
        if (row.connect_ready) throw new OrderingError("revision_conflict", "Il conto Stripe è già operativo.");
        if (mode === "existing") {
          const nonce = randomBytes(32).toString("base64url");
          await connection.query(`UPDATE pizzaos_restaurant_onboarding SET oauth_state=$2,oauth_expires_at=now()+interval '15 minutes'
            WHERE id=$1`, [row.id, hash(nonce)]);
          const url = new URL("https://connect.stripe.com/oauth/authorize");
          url.search = new URLSearchParams({
            response_type: "code", client_id: connectClientId, scope: "read_write", state: nonce,
            redirect_uri: `${adminOrigin}${callbackPath}`
          }).toString();
          return { url: url.toString() };
        }
        const account = row.connect_account_id ? await stripe.accounts.retrieve(row.connect_account_id) : await stripe.accounts.create({
          email: row.owner_email, country: "IT",
          controller: { losses: { payments: "stripe" }, fees: { payer: "account" }, requirement_collection: "stripe", stripe_dashboard: { type: "full" } },
          capabilities: { card_payments: { requested: true } },
          business_profile: { name: row.details.restaurantName },
          metadata: { pizzaosRegistration: row.id }
        }, { idempotencyKey: `pizzaos-connect-account:${row.id}` });
        await saveAccount(connection, row, account);
        const link = await stripe.accountLinks.create({ account: account.id, type: "account_onboarding", refresh_url: path, return_url: path });
        return { url: link.url };
      });
    },
    async callback(actor: IndividualActor, state: string, code?: string): Promise<string> {
      configured();
      if (!/^[\w-]{43}$/.test(state) || (code !== undefined && (!code.startsWith("ac_") || code.length > 200))) {
        throw new OrderingError("invalid_input", "Autorizzazione Stripe non valida.");
      }
      return inTransaction(pool, async connection => {
        const row = await registrationBy(connection, "oauth_state", hash(state));
        if (!row || row.owner_id !== actor.id || !row.oauth_expires_at || row.oauth_expires_at <= new Date()) {
          throw new OrderingError("forbidden", "Autorizzazione Stripe scaduta. Riapri Integrazioni per riprovare.");
        }
        if (!code) {
          await connection.query("UPDATE pizzaos_restaurant_onboarding SET oauth_state=NULL,oauth_expires_at=NULL WHERE id=$1", [row.id]);
          return `${integrationPath(row.store_id)}&stripe=interrotto`;
        }
        const authorization = await stripe.oauth.token({ grant_type: "authorization_code", code });
        if (!authorization.stripe_user_id || authorization.livemode !== (configuration?.environment === "production") || authorization.scope !== "read_write") {
          throw new OrderingError("invalid_input", "Il conto Stripe non è idoneo. Verifica ambiente e permessi.");
        }
        await saveAccount(connection, row, await stripe.accounts.retrieve(authorization.stripe_user_id));
        return integrationPath(row.store_id);
      });
    },
    async webhook(event: Stripe.Event): Promise<void> {
      if (!event.account || !["account.updated", "account.application.deauthorized", "capability.updated"].includes(event.type)) return;
      const accountId = event.account;
      await inTransaction(pool, async connection => {
        const row = await registrationBy(connection, "connect_account_id", accountId);
        if (!row) return;
        if (event.type === "account.application.deauthorized") {
          // A delayed deauthorization should not override a connection since restored.
          try { await stripe.accounts.retrieve(accountId); return; }
          catch (error) {
            if (!(error instanceof Stripe.errors.StripePermissionError)
              && !(error instanceof Stripe.errors.StripeInvalidRequestError && error.code === "resource_missing")) throw error;
          }
          await connection.query(`UPDATE pizzaos_restaurant_onboarding SET connect_status='restricted',connect_ready=false WHERE id=$1`, [row.id]);
          return;
        }
        try {
          const account = await stripe.accounts.retrieve(accountId);
          const status = connectStatus(account, row.connect_ready || row.connect_status === "restricted");
          await connection.query("UPDATE pizzaos_restaurant_onboarding SET connect_status=$2,connect_ready=$3 WHERE id=$1", [row.id, status, status === "ready"]);
        if (row.adopting_existing_store && !row.published_at && status === "ready") await activateExistingStore(connection, row.id);
        } catch (error) {
          if (row.connect_status === "restricted" && error instanceof Stripe.errors.StripePermissionError) return;
          throw error;
        }
      });
    }
  };
}
