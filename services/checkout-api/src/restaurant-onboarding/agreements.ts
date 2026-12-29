import { createHash, randomUUID } from "node:crypto";
import type {
  AgreementAcceptance, AgreementApproval, AgreementCapacity, AgreementEdition, AgreementNotice,
  AgreementPage, AgreementReceipt, AgreementSummary, IndividualActor
} from "@pizzaos/domain";
import type { Pool, PoolClient } from "pg";
import { OrderingError } from "../ordering-service";
import { inTransaction, registrationBy, type RegistrationRow } from "./repository";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");
const conflict = () => new OrderingError("revision_conflict", "Gli accordi o i dati della sede sono cambiati. Rileggi prima di confermare.");
const forbidden = () => new OrderingError("forbidden", "Operazione riservata al titolare della sede.");
const unavailable = () => new OrderingError("service_unavailable", "Documenti della pizzeria non disponibili.");
type Sql = Pool | PoolClient;
type Edition = { edition: number; digest: string; documents: AgreementEdition["documents"] };
type Evidence = {
  id: string | null; full_name: string; restaurant: string; email: string; actor_id: string;
  capacity: AgreementCapacity; accepted_at: Date; checked_at: Date | null;
};
function version(row: Pick<Edition, "edition" | "digest">) { return row.edition + "-" + row.digest; }
function receipt(row: Evidence): AgreementReceipt | null {
  return row.id ? {
    id: row.id, fullName: row.full_name, restaurant: row.restaurant, email: row.email,
    capacity: row.capacity, acceptedAt: row.accepted_at.toISOString(), checkedAt: row.checked_at?.toISOString() ?? null
  } : null;
}

async function source(origin?: string) {
  async function load(name: string) {
    if (!origin) throw unavailable();
    const response = await fetch(new URL("/accordi/" + name + ".html", origin), {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000)
    });
    if (response.status !== 200 || !/^text\/html\b/i.test(response.headers.get("content-type") ?? "")) throw unavailable();
    const html = await response.text();
    if (!/<html\b/i.test(html) || !/<\/html>/i.test(html) || html.length > 500000) throw unavailable();
    return { html, digest: digest(html) };
  }
  try {
    const [condizioni, trattamento, privacy] = await Promise.all(["condizioni", "trattamento", "privacy"].map(load));
    if (new Set([condizioni.digest, trattamento.digest, privacy.digest]).size !== 3) throw unavailable();
    return { documents: { condizioni, trattamento, privacy },
      digest: digest(JSON.stringify([condizioni.digest, trattamento.digest, privacy.digest])) };
  } catch { throw unavailable(); }
}

function identity(row: RegistrationRow) {
  return { fullName: [row.details.firstName, row.details.lastName].join(" ").trim(),
    email: row.owner_email, restaurant: row.details.restaurantName };
}
function expected(row: RegistrationRow, edition: Edition) {
  return digest(JSON.stringify([row.id, row.store_id, row.owner_id, identity(row), version(edition)]));
}
function isOwner(actor: IndividualActor, row: Pick<RegistrationRow, "owner_id" | "owner_email">) {
  return actor.id === row.owner_id && actor.email.toLowerCase() === row.owner_email.toLowerCase();
}

async function latest(sql: Sql) {
  return (await sql.query<Edition>("SELECT * FROM pizzaos_agreement_editions ORDER BY edition DESC LIMIT 1")).rows[0];
}
async function archive(sql: PoolClient, actor: IndividualActor, edition: Edition) {
  await sql.query(`INSERT INTO pizzaos_agreement_editions(edition,digest,documents,announced_by)
    VALUES($1,$2,$3,$4)`, [edition.edition, edition.digest, edition.documents, actor.id]);
}

// All edition changes take this transaction lock before comparing the previous version.
// Acceptance and first publication serialize with those changes, never with unrelated billing edits.
async function lock(sql: PoolClient) {
  await sql.query("SELECT pg_advisory_xact_lock(hashtext(current_schema()),hashtext('restaurant-agreements'))");
}
export async function proposalEdition(sql: PoolClient, actor?: IndividualActor, origin?: string) {
  await lock(sql);
  let current = await latest(sql);
  if (!current && actor) {
    current = { ...await source(origin), edition: 1 };
    await archive(sql, actor, current);
  }
  if (!current) throw unavailable();
  return { version: version(current), documents: current.documents };
}

export async function agreementSummaries(sql: Sql, actor: IndividualActor, storeId?: string) {
  const rows = await sql.query<Evidence & Edition & {
    store_id: string; owner_id: string; owner_email: string; announced_at: Date; effective_at: Date | null;
    published_at: Date | null;
    missed: AgreementSummary["missedDeadlines"] | null;
  }>(`WITH current AS (SELECT edition,digest,announced_at,
        CASE WHEN edition>1 THEN announced_at + interval '720 hours' END AS effective_at
      FROM pizzaos_agreement_editions ORDER BY edition DESC LIMIT 1)
    SELECT s.store_id,s.owner_id,s.owner_email,e.digest,e.announced_at,e.effective_at,r.id,r.full_name,
      r.restaurant,r.email,r.capacity,r.accepted_at,c.checked_at,
      e.edition, s.published_at, (
        SELECT jsonb_agg(jsonb_build_object('version',concat(d.edition,'-',d.digest),
          'effectiveAt', d.announced_at + interval '720 hours', 'acceptedAt', prior.accepted_at) ORDER BY d.edition DESC)
        FROM pizzaos_agreement_editions d
        CROSS JOIN LATERAL (
          SELECT min(p.accepted_at) AS accepted_at FROM pizzaos_agreement_receipts p
          WHERE p.registration_id=s.id AND p.edition=d.edition
        ) prior
        WHERE d.edition > 1 AND s.published_at <= d.announced_at
          AND d.announced_at + interval '720 hours' <= statement_timestamp()
          AND (prior.accepted_at IS NULL OR prior.accepted_at >= d.announced_at + interval '720 hours')
      ) AS missed
    FROM pizzaos_restaurant_onboarding s LEFT JOIN current e ON true
    LEFT JOIN pizzaos_agreement_receipts r ON r.registration_id=s.id AND r.edition=e.edition
      AND r.actor_id=s.owner_id AND lower(r.email)=lower(s.owner_email)
      AND r.full_name=trim(concat(s.details->>'firstName',' ',s.details->>'lastName'))
      AND r.restaurant=s.details->>'restaurantName'
    LEFT JOIN pizzaos_agreement_checks c ON c.receipt_id=r.id
    WHERE s.provisioned AND ($1::text IS NULL OR s.store_id=$1)`, [storeId ?? null]);
  return new Map(rows.rows.map(row => [row.store_id, {
    canSign: isOwner(actor, row), version: row.edition ? version(row) : null,
    announcedAt: row.announced_at?.toISOString() ?? null, effectiveAt: row.published_at && row.effective_at && row.published_at <= row.announced_at ? row.effective_at.toISOString() : null,
    receipt: receipt(row), reviewRequired: Boolean(row.missed), missedDeadlines: row.missed ?? []
  } satisfies AgreementSummary]));
}

export async function attestRegister(sql: PoolClient, storeId: string, actorId?: string, approval?: AgreementApproval) {
  if (!actorId || approval?.checkedRegister !== true) throw conflict();
  await lock(sql);
  const proof = (await agreementSummaries(sql, { id: actorId, email: "", name: "" }, storeId)).get(storeId)?.receipt;
  if (!proof || proof.id !== approval.receiptId) throw conflict();
  await sql.query("INSERT INTO pizzaos_agreement_checks(receipt_id,checked_by) VALUES($1,$2)", [proof.id, actorId]);
}

export function restaurantAgreements(pool: Pool, origin: string | undefined, superadmin: (actor: IndividualActor) => void,
  isSuper: (actor: IndividualActor) => boolean, assigned: (actor: IndividualActor, storeId: string) => Promise<boolean>) {
  async function authorize(actor: IndividualActor, storeId: string, write: boolean) {
    const row = await registrationBy(pool, "store_id", storeId);
    if (!row?.provisioned || ((write || !isSuper(actor)) && (!isOwner(actor, row) || !await assigned(actor, storeId)))) throw forbidden();
    return row;
  }
  async function agreements(actor: IndividualActor, storeId: string): Promise<AgreementPage> {
    const row = await authorize(actor, storeId, false);
    const summary = (await agreementSummaries(pool, actor, storeId)).get(storeId);
    if (!summary) throw conflict();
    const edition = await latest(pool);
    if ((edition ? version(edition) : null) !== summary.version) throw conflict();
    const active: Edition = edition ?? { ...await source(origin), edition: 1 };
    const history = await pool.query<Edition & Evidence>(`SELECT r.*,e.digest,e.documents,c.checked_at
      FROM pizzaos_agreement_receipts r JOIN pizzaos_agreement_editions e USING(edition)
      LEFT JOIN pizzaos_agreement_checks c ON c.receipt_id=r.id
      WHERE registration_id=$1 AND edition <= $2 ORDER BY edition DESC`, [row.id, active.edition]);
    return { summary, ...identity(row), expected: expected(row, active),
      current: { version: version(active), documents: active.documents },
      history: history.rows.map(entry => ({ edition: { version: version(entry), documents: entry.documents }, receipt: receipt(entry)! })) };
  }
  async function acceptAgreements(actor: IndividualActor, storeId: string, input: AgreementAcceptance) {
    if (input.conditions !== true || input.processing !== true || input.privacyRead !== true
      || !["owner", "representative"].includes(input.capacity)) throw new OrderingError("invalid_input", "Conferme incomplete.");
    await authorize(actor, storeId, true);
    const first = await latest(pool) ? undefined : await source(origin);
    await inTransaction(pool, async sql => {
      const row = await registrationBy(sql, "store_id", storeId);
      if (!row?.provisioned || !isOwner(actor, row)) throw forbidden();
      await lock(sql);
      let active = await latest(sql);
      if (!active && first) {
        active = { ...first, edition: 1 };
        await archive(sql, actor, active);
      }
      if (!active || expected(row, active) !== input.expected) throw conflict();
      const { fullName, restaurant, email } = identity(row);
      if (!fullName || !restaurant) throw conflict();
      const saved = await sql.query(`INSERT INTO pizzaos_agreement_receipts
        (id,registration_id,edition,actor_id,email,full_name,restaurant,capacity,conditions_accepted,processing_accepted,privacy_read)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
        [randomUUID(), row.id, active.edition, actor.id, email, fullName, restaurant, input.capacity, input.conditions, input.processing, input.privacyRead]);
      if (!saved.rowCount) {
        const previous = (await agreementSummaries(sql, actor, storeId)).get(storeId)?.receipt;
        if (previous?.capacity !== input.capacity) throw conflict();
      }
    });
    return agreements(actor, storeId);
  }
  async function agreementNotice(actor: IndividualActor, input?: AgreementNotice): Promise<AgreementNotice> {
    superadmin(actor);
    const candidate = await source(origin);
    function preview(current?: Edition) {
      return { previous: current ? version(current) : null,
        candidate: current?.digest === candidate.digest ? version(current)
          : version({ ...candidate, edition: (current?.edition ?? 0) + 1 }) };
    }
    if (!input) return preview(await latest(pool));
    return inTransaction(pool, async sql => {
      await lock(sql);
      const current = await latest(sql);
      const next = preview(current);
      if (next.previous === input.candidate && next.previous === next.candidate) return next;
      if (next.previous !== input.previous || next.candidate !== input.candidate || next.previous === next.candidate) throw conflict();
      const pending = await sql.query(`SELECT 1 FROM pizzaos_agreement_editions
        WHERE edition>1 AND announced_at + interval '720 hours' > clock_timestamp()`);
      if (pending.rowCount) throw new OrderingError("revision_conflict", "È già in corso un preavviso di 30 giorni.");
      const edition = { ...candidate, edition: (current?.edition ?? 0) + 1 };
      await archive(sql, actor, edition);
      return preview(edition);
    });
  }
  return { agreements, acceptAgreements, agreementNotice };
}
