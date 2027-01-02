import type { PoolClient } from "pg";
import type {
  SiteAttribution,
  SiteConsole,
  SiteEvent,
  SiteLeadInput,
  SiteMetric,
  SiteLead,
} from "@pizzaos/domain";
import { attribution } from "./validation";
import { conflict, current, version, type Database } from "./versions";

// Attribution is never an entitlement. Drop unrecognised or repeated assignments.
async function confirmed(db: Database, raw?: SiteAttribution): Promise<SiteAttribution | undefined> {
  const input = attribution.safeParse(raw);
  if (!input.success || input.data.revision > 2147483647) return;
  const { revision, assignments } = input.data;
  if (
    revision &&
    !(await db.query("SELECT 1 FROM pizzaos_site_publications WHERE revision=$1", [revision])).rowCount
  )
    return;
  const { content } = await version(db, revision);
  const seen = new Set<string>();
  return {
    ...input.data,
    assignments: assignments.filter((a) => {
      const test = content.experiments.find((e) => e.id === a.experiment && e.active && !e.archived);
      if (
        !test ||
        seen.has(test.id) ||
        !test.variants.some((v) => v.id === a.variant && v.weight > 0) ||
        !content.sections.some((s) => s.id === test.section && s.visible)
      )
        return false;
      seen.add(test.id);
      return true;
    }),
  };
}
async function log(db: Database, id: string, kind: string, source: SiteAttribution) {
  const written = await db.query(
    "INSERT INTO pizzaos_site_events(id,kind,attribution) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
    [id, kind, source],
  );
  if (
    !written.rowCount &&
    !(
      await db.query("SELECT 1 FROM pizzaos_site_events WHERE id=$1 AND kind=$2 AND attribution=$3", [
        id,
        kind,
        source,
      ])
    ).rowCount
  )
    conflict();
}
export async function recordSiteRegistration(db: PoolClient, id: string, input?: SiteAttribution) {
  const source = await confirmed(db, input);
  if (source) await log(db, "signup:" + id, "signup", source);
}
export async function recordEvent(db: Database, input: SiteEvent) {
  const source = await confirmed(db, input.attribution);
  if (source?.assignments.length) await log(db, "event:" + input.requestId, input.kind, source);
}
export async function recordLead(db: PoolClient, input: SiteLeadInput) {
  const source = await confirmed(db, input.attribution);
  const payload = { ...input, attribution: source };
  const written = await db.query(
    "INSERT INTO pizzaos_site_leads(id,payload) VALUES ($1,$2) ON CONFLICT DO NOTHING",
    [input.requestId, payload],
  );
  if (
    !written.rowCount &&
    !(
      await db.query("SELECT 1 FROM pizzaos_site_leads WHERE id=$1 AND payload=$2", [
        input.requestId,
        payload,
      ])
    ).rowCount
  )
    conflict();
  if (source?.assignments.length) await log(db, "lead:" + input.requestId, "lead", source);
  return written.rowCount === 1 ? payload : undefined;
}

export async function historyPage(db: Database, before?: number) {
  const history = await db.query<SiteConsole["history"][number]>(
    `SELECT revision,author,created_at AS "createdAt"
    FROM pizzaos_site_versions WHERE ($1::int IS NULL OR revision<$1) ORDER BY revision DESC LIMIT 501`,
    [before],
  );
  return {
    history: history.rows.slice(0, 500),
    ...(history.rows.length > 500 ? { historyCursor: history.rows[499].revision } : {}),
  };
}

export async function leadsPage(db: Database, before?: string) {
  const contacts = await db.query<{ payload: SiteLeadInput } & Omit<SiteLead, keyof SiteLeadInput>>(
    `SELECT id,payload,created_at AS "createdAt",revision,status,notes
    FROM pizzaos_site_leads WHERE ($1::text IS NULL OR (created_at,id)<(SELECT created_at,id FROM pizzaos_site_leads WHERE id=$1))
    ORDER BY created_at DESC,id DESC LIMIT 41`,
    [before],
  );
  const leads = contacts.rows.slice(0, 40).map(({ payload, ...rest }) => ({ ...payload, ...rest }));
  return { leads, ...(contacts.rows.length > 40 ? { leadsCursor: leads[39].id } : {}) };
}

export async function consoleState(db: PoolClient): Promise<SiteConsole> {
  const draft = await current(db);
  const published = await current(db, true);
  const metrics = await db.query<SiteMetric>(`WITH revenue AS (
    SELECT registration_id, SUM((document->>'paidCents')::bigint) AS cents
    FROM pizzaos_restaurant_invoices WHERE document->>'status'='paid' GROUP BY registration_id
  )
  SELECT a->>'experiment' AS experiment,a->>'variant' AS variant,
    COUNT(*) FILTER(WHERE kind='view')::int AS views,COUNT(*) FILTER(WHERE kind='click')::int AS clicks,
    COUNT(*) FILTER(WHERE kind='lead')::int AS leads,COUNT(*) FILTER(WHERE kind='signup')::int AS signups,
    COUNT(*) FILTER(WHERE o.paid_initial)::int AS subscriptions,COALESCE(SUM(r.cents),0)::float8 AS "revenueCents"
  FROM pizzaos_site_events e
  CROSS JOIN LATERAL jsonb_array_elements(e.attribution->'assignments') a
  LEFT JOIN pizzaos_restaurant_onboarding o ON e.kind='signup' AND e.id='signup:'||o.id
  LEFT JOIN revenue r ON r.registration_id=o.id
  GROUP BY 1,2 ORDER BY 1,2`);
  return { draft, published, ...(await historyPage(db)), ...(await leadsPage(db)), metrics: metrics.rows };
}
