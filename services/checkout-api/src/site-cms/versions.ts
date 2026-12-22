import { isDeepStrictEqual as same } from "node:util";
import type { Pool, PoolClient } from "pg";
import { initialSiteDraft } from "./topics";
import type { SiteMutation, SiteSnapshot } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
import { content, parse } from "./validation";

export type Database = Pool | PoolClient;
export function conflict(): never {
  throw new OrderingError(
    "revision_conflict",
    "I dati sono cambiati. Confronta la bozza con la versione aggiornata.",
  );
}
function object(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
// A newer edit may be retained only if it does not change the intent of this write.
function merge(base: unknown, local: unknown, remote: unknown): unknown {
  if (same(base, local)) return remote;
  if (same(base, remote) || same(local, remote)) return local;
  if (
    Array.isArray(base) &&
    Array.isArray(local) &&
    Array.isArray(remote) &&
    base.length === remote.length &&
    base.length === local.length &&
    base.every(
      (v, i) => object(v) && typeof v.id === "string" && v.id === remote[i]?.id && v.id === local[i]?.id,
    )
  ) {
    return base.map((v, i) => merge(v, local[i], remote[i]));
  }
  if (object(base) && object(local) && object(remote)) {
    const result: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
      const value = merge(base[k], local[k], remote[k]);
      if (value !== undefined) result[k] = value;
    }
    return result;
  }
  return conflict();
}
// Normalize historical snapshots on read without rewriting the stored revision.
function withDefaults(snapshot: SiteSnapshot): SiteSnapshot {
  const { content } = snapshot;
  return { ...snapshot, content: {
    ...content,
    capacityStoryVisible: content.capacityStoryVisible ?? true,
    pages: content.pages ?? structuredClone(initialSiteDraft.pages),
  } };
}

const initial: SiteSnapshot = { revision: 0, content: initialSiteDraft };
export async function version(db: Database, revision: number): Promise<SiteSnapshot> {
  if (revision === 0) return initial;
  if (!Number.isSafeInteger(revision) || revision < 0 || revision > 2147483647) return conflict();
  const result = await db.query<SiteSnapshot>(
    "SELECT revision,content FROM pizzaos_site_versions WHERE revision=$1",
    [revision],
  );
  return withDefaults(result.rows[0] ?? conflict());
}
export async function current(db: Database, published = false): Promise<SiteSnapshot> {
  const result = await db.query<SiteSnapshot>(`SELECT revision,content FROM pizzaos_site_versions
    ${published ? "JOIN pizzaos_site_publications USING(revision)" : ""} ORDER BY revision DESC LIMIT 1`);
  return withDefaults(result.rows[0] ?? initial);
}
export async function readPublishedSite(db: Database): Promise<SiteSnapshot> {
  const { revision, content } = await current(db, true);
  const sections = content.sections.filter((s) => s.visible);
  const pages = content.pages.filter(page => page.visible);
  const visible = (id: string) => sections.some((s) => s.id === id);
  return {
    revision,
    content: {
      ...content,
      sections,
      pages: pages.map(page => ({
        ...page, related: page.related.filter(id => pages.some(other => other.id === id)),
      })),
      faq: visible("faq") ? content.faq : [],
      features: visible("pricing") || visible("catalog") ? content.features : [],
      experiments: content.experiments.filter(
        (e) => visible(e.section) && !e.archived && (e.active || e.winner),
      ),
    },
  };
}
export async function change(db: PoolClient, op: SiteMutation, author: string) {
  if (op.action === "lead") {
    const result = await db.query(
      "UPDATE pizzaos_site_leads SET status=$1, notes=$2, revision=revision+1 WHERE id=$3 AND revision=$4",
      [op.status, op.notes, op.id, op.revision],
    );
    if (!result.rowCount) conflict();
    return;
  }
  await db.query("SELECT pg_advisory_xact_lock(647041904)");
  const draft = await current(db);
  if (op.action !== "save" && op.draftRevision !== draft.revision) conflict();
  if (op.action === "publish") {
    const published = await current(db, true);
    if (published.revision !== op.publishedRevision) conflict();
    if (draft.revision !== published.revision)
      await db.query("INSERT INTO pizzaos_site_publications(revision) VALUES ($1)", [draft.revision]);
    return;
  }
  if (op.action === "save" && !same((await version(db, op.expected.revision)).content, op.expected.content))
    conflict();
  const next =
    op.action === "restore"
      ? (await version(db, op.revision)).content
      : parse(content, merge(op.expected.content, op.content, draft.content));
  if (!same(draft.content, next)) {
    // Allow for the eight pages on historical drafts. Two snapshots must fit in a 1 MiB request.
    if (Buffer.byteLength(JSON.stringify(next)) > 500_000)
      throw new OrderingError("invalid_input", "Contenuti troppo grandi.");
    await db.query("INSERT INTO pizzaos_site_versions(revision,content,author) VALUES($1,$2,$3)", [
      draft.revision + 1,
      next,
      author,
    ]);
  }
}

/** Hold through the onboarding insert, so a concurrent publication cannot change the confirmed offer. */
export async function lockedPublishedSite(db: PoolClient): Promise<SiteSnapshot> {
  await db.query("SELECT pg_advisory_xact_lock_shared(647041904)");
  return readPublishedSite(db);
}
