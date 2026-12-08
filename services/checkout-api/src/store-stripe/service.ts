import { randomUUID } from "node:crypto";
import type { IndividualActor, StoreStripeReadiness, StoreStripeStatus } from "@pizzaos/domain";
import type { Pool } from "pg";
import type Stripe from "stripe";
import { acquireOrderingResources } from "../entity-ordering-storage/resources";
import { mapRef } from "../entity-ordering-storage/records";
import type { OrderingSql } from "../entity-ordering-storage/sql";
import { OrderingError } from "../ordering-error";

interface StoreStripeLink {
  store_id: string;
  account_id: string | null;
  enabled: boolean;
  readiness: StoreStripeReadiness;
  revision: number;
  creation_id: string | null;
  creation_started_at: Date | null;
}

type AccountReadiness = Exclude<StoreStripeReadiness, "unlinked">;
type Environment = "test" | "production";
const accountIdPattern = /^acct_[A-Za-z0-9]+$/;
const creationWindowMs = 23 * 60 * 60 * 1000;

const forbidden = () => new OrderingError("forbidden", "Configurazione Stripe non disponibile per questa sede.");
const conflict = () => new OrderingError("revision_conflict", "La configurazione Stripe è cambiata. Aggiorna e riprova.");
const unavailable = () => new OrderingError("service_unavailable", "Collegamento Stripe temporaneamente indisponibile. Riprova.");

function hasCode(error: unknown, code: string): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === code;
}

function readiness(account: Stripe.Account): AccountReadiness {
  const fullDashboard = account.controller?.stripe_dashboard?.type === "full";
  if (!fullDashboard || account.controller?.fees?.payer !== "account") return "restricted";
  if (account.charges_enabled && account.payouts_enabled && account.capabilities?.card_payments === "active") return "ready";
  const requirements = account.requirements;
  if (requirements?.disabled_reason?.startsWith("rejected.") || requirements?.disabled_reason === "listed") return "restricted";
  if (!account.details_submitted || requirements?.currently_due?.length || requirements?.past_due?.length) return "action_required";
  if (requirements?.pending_verification?.length || requirements?.disabled_reason === "requirements.pending_verification") return "pending";
  return "restricted";
}

function onboardingOrigin(value: string, environment: Environment): URL {
  let origin: URL;
  try { origin = new URL(value); } catch { throw forbidden(); }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
  if (origin.origin !== value || (origin.protocol !== "https:" && !(environment === "test" && local && origin.protocol === "http:"))) throw forbidden();
  return origin;
}

export function createStoreStripeService({ pool, stripe, environment, superadminEmails, existingAccounts = new Map(),
  connectConfigured = true, now = () => new Date() }: {
  pool: Pool;
  stripe: Pick<Stripe, "accounts" | "accountLinks">;
  environment: Environment;
  superadminEmails: readonly string[];
  existingAccounts?: ReadonlyMap<string, string>;
  connectConfigured?: boolean;
  now?: () => Date;
}) {
  const superadmins = new Set(superadminEmails.map(email => email.toLowerCase()));
  const team = (actor: IndividualActor) => superadmins.has(actor.email.toLowerCase());
  const canAdopt = (actor: IndividualActor, storeId: string, link?: StoreStripeLink) =>
    team(actor) && existingAccounts.has(storeId) && !link?.account_id && !link?.creation_id;
  let platformId: string | undefined;

  function assertConfigured() {
    if (!connectConfigured) throw new OrderingError("service_unavailable", "Collegamento Stripe non configurato per questo ambiente.");
  }

  function status(actor: IndividualActor, storeId: string, link?: StoreStripeLink): StoreStripeStatus {
    return { enabled: link?.enabled ?? false, revision: link?.revision ?? 0, readiness: link?.readiness ?? "unlinked",
      ...(canAdopt(actor, storeId, link) ? { canAdoptExisting: true } : {}) };
  }

  async function authorize(sql: OrderingSql, actor: IndividualActor, storeId: string, teamOnly = false) {
    if (teamOnly && !team(actor)) throw forbidden();
    const allowed = await sql.query(`SELECT 1 FROM ordering_entity_records s WHERE s.namespace='ordering-stores' AND s.id=$1
      AND ($3::boolean OR EXISTS (SELECT 1 FROM ordering_entity_records m WHERE m.namespace='ordering-memberships'
      AND m.store_id=s.id AND lower(m.document->'value'->>'email')=lower($2)))`, [storeId, actor.email, team(actor)]);
    if (!allowed.rowCount) throw forbidden();
  }

  const get = async (sql: OrderingSql, storeId: string, lock = false) => (await sql.query<StoreStripeLink>(
    `SELECT * FROM store_stripe_accounts WHERE environment=$1 AND store_id=$2${lock ? " FOR UPDATE" : ""}`,
    [environment, storeId])).rows[0];

  async function transaction<T>(mutate: (sql: OrderingSql) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    let discard = false;
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL transaction_timeout='10s'");
      const control = await client.query("SELECT 1 FROM ordering_storage_control WHERE id=1 AND mode='entities' AND NOT writes_paused FOR SHARE");
      if (!control.rowCount) throw unavailable();
      const result = await mutate(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { discard = true; }
      if (hasCode(error, "23505")) throw conflict();
      throw error;
    } finally { client.release(discard); }
  }

  function write<T>(actor: IndividualActor, storeId: string, teamOnly: boolean, mutate: (sql: OrderingSql) => Promise<T>) {
    return transaction(async sql => {
      await acquireOrderingResources(sql, [
        { ref: { namespace: "ordering-access", id: storeId }, mode: "shared" },
        { ref: mapRef("stores", storeId), mode: "shared" },
        { ref: { namespace: "store-stripe", id: storeId }, mode: "exclusive" }
      ]);
      await authorize(sql, actor, storeId, teamOnly);
      return mutate(sql);
    });
  }

  async function getPlatformId(): Promise<string> {
    if (platformId) return platformId;
    try {
      const account = await stripe.accounts.retrieve();
      if (!accountIdPattern.test(account.id)) throw unavailable();
      platformId = account.id;
      return account.id;
    } catch { throw unavailable(); }
  }

  async function providerStatus(accountId: string): Promise<AccountReadiness> {
    if (accountId === await getPlatformId()) return "restricted";
    try {
      const account = await stripe.accounts.retrieve(accountId);
      return account.id === accountId ? readiness(account) : "restricted";
    } catch (error) {
      if (hasCode(error, "resource_missing")) return "restricted";
      throw unavailable();
    }
  }

  async function refresh(link: StoreStripeLink): Promise<void> {
    const accountId = link.account_id;
    if (!accountId) return;
    for (let attempt = 0; attempt < 4; attempt++) {
      const observed = await providerStatus(accountId);
      if (observed !== link.readiness) {
        const updated = await transaction(sql => sql.query(`UPDATE store_stripe_accounts SET readiness=$5,revision=revision+1
          WHERE environment=$1 AND store_id=$2 AND account_id=$3 AND revision=$4`,
          [environment, link.store_id, accountId, link.revision, observed]));
        if (updated.rowCount) return;
      }
      const current = await get(pool, link.store_id);
      if (current?.account_id !== accountId || current.readiness === observed) return;
      link = current;
    }
    throw unavailable();
  }

  async function reserveAccount(actor: IndividualActor, storeId: string): Promise<StoreStripeLink> {
    return write(actor, storeId, false, async sql => {
      const link = await get(sql, storeId, true);
      if (!link?.enabled) throw forbidden();
      if (link.account_id || link.creation_id) return link;
      if (existingAccounts.has(storeId)) throw new OrderingError("invalid_transition", "Prima verifica il conto Stripe già configurato per questa sede.");
      return (await sql.query<StoreStripeLink>(`UPDATE store_stripe_accounts SET creation_id=$3,creation_started_at=$4,revision=revision+1
        WHERE environment=$1 AND store_id=$2 RETURNING *`, [environment, storeId, randomUUID(), now()])).rows[0];
    });
  }

  async function createReservedAccount(link: StoreStripeLink): Promise<string> {
    if (link.account_id) return link.account_id;
    if (!link.creation_id || !link.creation_started_at) throw conflict();
    const creationId = link.creation_id;
    const expired = now().getTime() - link.creation_started_at.getTime() >= creationWindowMs;
    const account = expired ? await recoverCreation(link.store_id, creationId) : await createAccount(link.store_id, creationId);
    if (!account) throw new OrderingError("service_unavailable", "Creazione del conto Stripe da verificare prima di riprovare.");
    if (!accountIdPattern.test(account.id)) throw unavailable();
    const assigned = await transaction(sql => sql.query(`UPDATE store_stripe_accounts SET account_id=$3,readiness=$4,revision=revision+1,
      creation_id=NULL,creation_started_at=NULL WHERE environment=$1 AND store_id=$2 AND creation_id=$5 AND account_id IS NULL`,
      [environment, link.store_id, account.id, readiness(account), link.creation_id]));
    if (assigned.rowCount || (await get(pool, link.store_id))?.account_id === account.id) return account.id;
    throw conflict();
  }

  async function createAccount(storeId: string, creationId: string): Promise<Stripe.Account> {
    try {
      return await stripe.accounts.create({
        country: "IT",
        controller: { fees: { payer: "account" }, losses: { payments: "stripe" }, requirement_collection: "stripe",
          stripe_dashboard: { type: "full" } },
        capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
        metadata: { pizzaosStoreId: storeId, pizzaosStripeCreation: creationId }
      }, { idempotencyKey: `pizzaos-store-connect:${environment}:${creationId}` });
    } catch { throw unavailable(); }
  }

  async function recoverCreation(storeId: string, creationId: string): Promise<Stripe.Account | undefined> {
    try {
      let existing: Stripe.Account | undefined;
      for await (const account of stripe.accounts.list({ limit: 100 })) {
        if (account.metadata?.pizzaosStoreId !== storeId || account.metadata.pizzaosStripeCreation !== creationId) continue;
        if (existing) throw unavailable();
        existing = account;
      }
      return existing;
    } catch { throw unavailable(); }
  }

  async function linkForActor(actor: IndividualActor, storeId: string, accountId: string) {
    await authorize(pool, actor, storeId);
    const link = await get(pool, storeId);
    if (!link?.enabled || link.account_id !== accountId) throw forbidden();
    return link;
  }

  return {
    async read(actor: IndividualActor, storeId: string) {
      await authorize(pool, actor, storeId);
      return status(actor, storeId, await get(pool, storeId));
    },

    async reconcile(actor: IndividualActor, storeId: string) {
      await authorize(pool, actor, storeId);
      const link = await get(pool, storeId);
      if (connectConfigured && link?.account_id) await refresh(link);
      await authorize(pool, actor, storeId);
      return status(actor, storeId, await get(pool, storeId));
    },

    async setEnabled(actor: IndividualActor, storeId: string, input: { enabled: boolean; expectedRevision: number }) {
      if (input.enabled) assertConfigured();
      return write(actor, storeId, true, async sql => {
        const link = await get(sql, storeId, true);
        if ((link?.enabled ?? false) === input.enabled) return status(actor, storeId, link);
        if ((link?.revision ?? 0) !== input.expectedRevision) throw conflict();
        const updated = await sql.query<StoreStripeLink>(`INSERT INTO store_stripe_accounts(environment,store_id,enabled,revision) VALUES($1,$2,$3,1)
          ON CONFLICT (environment,store_id) DO UPDATE SET enabled=EXCLUDED.enabled,revision=store_stripe_accounts.revision+1
          RETURNING *`, [environment, storeId, input.enabled]);
        return status(actor, storeId, updated.rows[0]);
      });
    },

    async startOnboarding(actor: IndividualActor, storeId: string, input: { requestId: string }, returnOrigin: string) {
      assertConfigured();
      const origin = onboardingOrigin(returnOrigin, environment);
      const accountId = await createReservedAccount(await reserveAccount(actor, storeId));
      const link = await linkForActor(actor, storeId, accountId);
      const destination = (flow: "return" | "refresh") => {
        const url = new URL("/operazioni/integrazioni", origin);
        url.search = new URLSearchParams({ sede: storeId, stripe: flow }).toString();
        return url.href;
      };
      let redirectUrl: string;
      try {
        const response = await stripe.accountLinks.create({ account: accountId, type: "account_onboarding",
          refresh_url: destination("refresh"), return_url: destination("return") },
        { idempotencyKey: `pizzaos-connect-link:${accountId}:${input.requestId}` });
        const redirect = new URL(response.url);
        if (redirect.protocol !== "https:" || redirect.hostname !== "connect.stripe.com") throw unavailable();
        redirectUrl = redirect.href;
      } catch { throw unavailable(); }
      if ((await linkForActor(actor, storeId, accountId)).revision !== link.revision) throw conflict();
      return { redirectUrl };
    },

    async activeAccount(storeId: string, sql: OrderingSql = pool, lock = false): Promise<string | null> {
      if (!connectConfigured) return null;
      const result = await sql.query<{ account_id: string }>(`SELECT account_id FROM store_stripe_accounts
        WHERE environment=$1 AND store_id=$2 AND enabled AND readiness='ready'${lock ? " FOR SHARE" : ""}`, [environment, storeId]);
      return result.rows[0]?.account_id ?? null;
    },

    async accountUpdated(accountId: string): Promise<void> {
      if (!connectConfigured) return;
      const { rows } = await pool.query<StoreStripeLink>(
        "SELECT * FROM store_stripe_accounts WHERE environment=$1 AND account_id=$2", [environment, accountId]);
      if (rows[0]) await refresh(rows[0]);
    },

    async adoptExisting(actor: IndividualActor, storeId: string, input: { expectedRevision: number; confirm: boolean }) {
      assertConfigured();
      await authorize(pool, actor, storeId, true);
      const accountId = existingAccounts.get(storeId);
      if (!accountId || !accountIdPattern.test(accountId)) throw new OrderingError("not_found", "Non c’è un conto Stripe da verificare per questa sede.");
      const observed = await providerStatus(accountId);
      return write(actor, storeId, true, async sql => {
        const link = await get(sql, storeId, true);
        if (link?.account_id === accountId) return { accountId, status: status(actor, storeId, link) };
        if ((link?.revision ?? 0) !== input.expectedRevision || link?.account_id || link?.creation_id) throw conflict();
        if (observed !== "ready") throw new OrderingError("invalid_transition", "Il conto Stripe configurato non è abilitato a incassare.");
        const used = await sql.query("SELECT 1 FROM store_stripe_accounts WHERE environment=$1 AND account_id=$2", [environment, accountId]);
        if (used.rowCount) throw conflict();
        if (!input.confirm) return { accountId, status: { ...status(actor, storeId, link), readiness: observed } };
        const updated = await sql.query<StoreStripeLink>(`INSERT INTO store_stripe_accounts(environment,store_id,account_id,enabled,readiness,revision)
          VALUES($1,$2,$3,true,$4,1) ON CONFLICT (environment,store_id) DO UPDATE SET account_id=EXCLUDED.account_id,
          enabled=true,readiness=EXCLUDED.readiness,revision=store_stripe_accounts.revision+1 RETURNING *`,
        [environment, storeId, accountId, observed]);
        return { accountId, status: status(actor, storeId, updated.rows[0]) };
      });
    }
  };
}

export type StoreStripeService = ReturnType<typeof createStoreStripeService>;
