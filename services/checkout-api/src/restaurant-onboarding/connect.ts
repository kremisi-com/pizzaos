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

const creationWindow = 23 * 60 * 60 * 1000;
const firstAttemptLease = 30_000; // Longer than the transaction timeout.
const correctedPrefix = "create:transfers:";
const missingTransfers = "Accounts do not currently support `card_payments` without `transfers`.";
const missingTransfersAcacia = missingTransfers + " Please visit https://stripe.com/docs/connect/account-capabilities#card-payments for more details.";

async function createAccount(stripe: Stripe, row: RegistrationRow, environment: RestaurantStripeConfiguration["environment"]) {
  const corrected = row.oauth_state?.startsWith(correctedPrefix);
  if (corrected && environment !== "test") throw new OrderingError("service_unavailable", "Collegamento Stripe non disponibile.");
  const idempotencyKey = corrected ? `pizzaos-connect-transfers:${row.id}` : `pizzaos-connect-account:${row.id}`;
  const params: Stripe.AccountCreateParams = {
    email: row.owner_email, country: "IT",
    controller: { losses: { payments: "stripe" }, fees: { payer: "account" }, requirement_collection: "stripe", stripe_dashboard: { type: "full" } },
    capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
    business_profile: { name: row.details.restaurantName },
    metadata: { pizzaosRegistration: row.id }
  };
  try {
    return await stripe.accounts.create(params, { idempotencyKey });
  } catch (conflict) {
    if (corrected || environment !== "test" || !(conflict instanceof Stripe.errors.StripeIdempotencyError)
      || conflict.statusCode !== 400) throw conflict;
    // A mismatch alone says nothing about whether the original request succeeded.
    // Reproduce its exact body under the same key before considering a new one.
    try {
      return await stripe.accounts.create({ ...params, capabilities: { card_payments: { requested: true } } }, { idempotencyKey });
    } catch (original) {
      if (original instanceof Stripe.errors.StripeInvalidRequestError && original.statusCode === 400 &&
        original.headers?.["idempotent-replayed"] === "true" &&
        (original.message === missingTransfers || original.message === missingTransfersAcacia)) return null;
      // Do not let a failed replay clear the reservation as a fresh validation failure.
      throw conflict;
    }
  }
}

export function createRestaurantConnect(pool: Pool, stripe: Stripe, configuration: RestaurantStripeConfiguration | undefined, integrations?: PlatformIntegrationService) {
  function configured() {
    if (!configuration) throw new OrderingError("service_unavailable", "Collegamento Stripe non disponibile.");
    return configuration;
  }

  async function lockStore(connection: PoolClient, actor: IndividualActor, storeId: string) {
    const row = await registrationBy(connection, "store_id", storeId);
    if (!row?.provisioned || row.owner_id !== actor.id) throw new OrderingError("forbidden", "Solo il titolare può collegare Stripe.");
    if (row.connect_ready) throw new OrderingError("revision_conflict", "Il conto Stripe è già operativo.");
    return row;
  }

  return {
    async connect(actor: IndividualActor, storeId: string, mode: "new" | "existing") {
      const { adminOrigin, connectClientId } = configured();
      await integrations?.admit("stripe", `connect:${actor.id}:${storeId}:${mode}`);
      const path = `${adminOrigin}${integrationPath(storeId)}`;
      const attempt = `create:${randomBytes(24).toString("hex")}`;
      const start = await inTransaction(pool, async connection => {
        const row = await lockStore(connection, actor, storeId);
        // A creation reservation cannot match a SHA-256 OAuth state.
        const creating = row.oauth_state?.startsWith("create:");
        if (creating && (mode !== "new" || !row.oauth_expires_at || row.oauth_expires_at <= new Date())) {
          throw new OrderingError("service_unavailable", "Collegamento Stripe non disponibile.");
        }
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
        if (!row.connect_account_id && !creating) {
          await connection.query(`UPDATE pizzaos_restaurant_onboarding SET oauth_state=$2,oauth_expires_at=clock_timestamp()+$3 * interval '1 millisecond'
            WHERE id=$1`, [row.id, attempt, creationWindow]);
        }
        return { registration: row.id, reservation: creating ? row.oauth_state : attempt };
      });
      if (start.url) return { url: start.url };
      const resolveAccount = (reservation: string | null | undefined) => inTransaction(pool, async connection => {
        const row = await lockStore(connection, actor, storeId);
        const { rows: [clock] } = await connection.query<{ now: Date }>("SELECT clock_timestamp() AS now");
        const remaining = (row.oauth_expires_at?.getTime() ?? 0) - clock.now.getTime();
        const first = row.oauth_state === attempt || row.oauth_state === correctedPrefix + attempt;
        const firstWindow = remaining > creationWindow - firstAttemptLease;
        // Only the original request can rule out a prior ambiguous create.
        if (row.id !== start.registration || (!row.connect_account_id &&
          (row.oauth_state !== reservation || remaining <= 0 || first !== firstWindow))) {
          throw new OrderingError("service_unavailable", "Collegamento Stripe non disponibile.");
        }
        let account: Stripe.Account;
        if (row.connect_account_id) account = await stripe.accounts.retrieve(row.connect_account_id);
        else {
          try {
            const created = await createAccount(stripe, row, configuration?.environment);
            if (!created) {
              // Commit the choice before the corrected POST, including on a lost response.
              const next = correctedPrefix + reservation;
              await connection.query("UPDATE pizzaos_restaurant_onboarding SET oauth_state=$2 WHERE id=$1", [row.id, next]);
              return { next };
            }
            account = created;
          } catch (error) {
            if (row.oauth_state !== attempt || !(error instanceof Stripe.errors.StripeInvalidRequestError)
              || error.statusCode !== 400) throw error;
            await connection.query("UPDATE pizzaos_restaurant_onboarding SET oauth_state=NULL,oauth_expires_at=NULL WHERE id=$1", [row.id]);
            return { error };
          }
        }
        if (!row.connect_account_id && configuration?.environment === "test") {
          // Keep the account creation payload stable for retries. Acacia's SDK
          // accepts capability IDs here even when absent from AccountCreateParams.
          try {
            await stripe.accounts.updateCapability(account.id, "satispay_payments", { requested: true },
              { idempotencyKey: `pizzaos-connect-satispay:${row.id}`, timeout: 3000, maxNetworkRetries: 0 });
          } catch (error) {
            // Satispay is optional. Checkout independently checks its actual status.
            if (!(error instanceof Stripe.errors.StripeError)) throw error;
          }
        }
        await saveAccount(connection, row, account);
        return { accountId: account.id };
      });
      const initial = await resolveAccount(start.reservation);
      const result = initial.next ? await resolveAccount(initial.next) : initial;
      if (result.error) throw result.error;
      if (!result.accountId) throw new OrderingError("service_unavailable", "Collegamento Stripe non disponibile.");
      const link = await stripe.accountLinks.create({ account: result.accountId, type: "account_onboarding", refresh_url: path, return_url: path });
      return { url: link.url };
    },
    async callback(actor: IndividualActor, state: string, code?: string): Promise<string> {
      configured();
      if (!/^[\w-]{43}$/.test(state) || (code !== undefined && (!code.startsWith("ac_") || code.length > 200))) {
        throw new OrderingError("invalid_input", "Autorizzazione Stripe non valida.");
      }
      // Commit consumption before exchange. Reusing an OAuth code revokes access.
      const exchange = `exchange:${hash(state)}`;
      const interrupted = await inTransaction(pool, async connection => {
        const row = await registrationBy(connection, "oauth_state", hash(state));
        if (!row || row.owner_id !== actor.id || !row.oauth_expires_at || row.oauth_expires_at <= new Date()) {
          throw new OrderingError("forbidden", "Autorizzazione Stripe scaduta. Riapri Integrazioni per riprovare.");
        }
        if (!code) {
          await connection.query("UPDATE pizzaos_restaurant_onboarding SET oauth_state=NULL,oauth_expires_at=NULL WHERE id=$1", [row.id]);
          return `${integrationPath(row.store_id)}&stripe=interrotto`;
        }
        await connection.query("UPDATE pizzaos_restaurant_onboarding SET oauth_state=$2 WHERE id=$1", [row.id, exchange]);
        return null;
      });
      if (interrupted) return interrupted;
      return inTransaction(pool, async connection => {
        const row = await registrationBy(connection, "oauth_state", exchange);
        if (!row?.provisioned || row.owner_id !== actor.id || row.connect_ready || !row.oauth_expires_at || row.oauth_expires_at <= new Date() || !code) {
          throw new OrderingError("forbidden", "Autorizzazione Stripe scaduta. Riapri Integrazioni per riprovare.");
        }
        const authorization = await stripe.oauth.token({ grant_type: "authorization_code", code }, { maxNetworkRetries: 0 });
        if (!authorization.stripe_user_id || authorization.livemode !== (configuration?.environment === "production") || authorization.scope !== "read_write") {
          throw new OrderingError("invalid_input", "Il conto Stripe non è idoneo. Verifica ambiente e permessi.");
        }
        const account = await stripe.accounts.retrieve(authorization.stripe_user_id);
        if (account.id !== authorization.stripe_user_id || account.type !== "standard") {
          throw new OrderingError("invalid_input", "Il conto Stripe non è idoneo. Verifica ambiente e permessi.");
        }
        await saveAccount(connection, row, account);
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
