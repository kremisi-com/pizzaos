import type { Pool, PoolClient } from "pg";
import type { OrderingRepository, OrderingState } from "./ordering-contract";

export function emptyOrderingState(): OrderingState {
  return { stores: {}, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 };
}

interface SnapshotRow {
  version: string;
  snapshot: OrderingState | null;
}

const lockedSnapshot = `
  SELECT snapshot_version AS version,
    CASE WHEN snapshot_version = $1::uuid THEN NULL ELSE snapshot END AS snapshot
  FROM individual_ordering_state WHERE id = 1 FOR UPDATE
`;
const committedSnapshot = lockedSnapshot.replace("FOR UPDATE", "");

/** Row lock coordinates writers across service instances; aborted callbacks never commit. */
export interface OrderingTransactionContext { before: OrderingState; after: OrderingState; now: Date; }
export interface OrderingRepositoryHooks {
  beforeCommit?(connection: PoolClient, context: OrderingTransactionContext): Promise<void>;
  enrichContext?(connection: PoolClient, state: OrderingState, context: import("./ordering-selection").OrderingContext, write: boolean): Promise<void>;
  /** Opt-in local diagnostics. Contains durations only, never domain data or SQL parameters. */
  observePhase?(phase: string, elapsedMs: number): void;
  /** Opt-in entity-adapter evidence: actual rows transferred per batch, without identifiers or payloads. */
  observeEntityBatch?(batch: { operation: "read" | "write"; entityKind: string; rows: number }): void;
}
export function createPostgresOrderingRepository(pool: Pool, hooks: OrderingRepositoryHooks = {}): OrderingRepository {
  let lastRead: { version: string; json: string } | undefined;

  return {
    async read<T>(work: (state: OrderingState) => T | Promise<T>): Promise<T> {
      const started = performance.now();
      const cached = lastRead;
      const row = (await pool.query<SnapshotRow>(committedSnapshot, [cached?.version ?? null])).rows[0];
      hooks.observePhase?.("readSnapshotSqlAndDecode", performance.now() - started);
      const detachedStarted = performance.now();
      const original = !row ? undefined : row.snapshot === null && cached?.version === row.version ? cached.json : JSON.stringify(row.snapshot);
      // Cache only the committed representation, before the caller can mutate its detached draft.
      if (row && original !== undefined) lastRead = { version: row.version, json: original };
      else lastRead = undefined;
      const state: OrderingState = row?.snapshot ?? (original === undefined ? emptyOrderingState() : JSON.parse(original));
      hooks.observePhase?.("readDraftAndCache", performance.now() - detachedStarted);
      const callbackStarted = performance.now();
      const value = await work(state);
      hooks.observePhase?.("readCallback", performance.now() - callbackStarted);
      const result = structuredClone(value);
      hooks.observePhase?.("readTotal", performance.now() - started);
      return result;
    },
    async transact<T>(work: (state: OrderingState) => T | Promise<T>): Promise<T> {
      const totalStarted = performance.now();
      let phaseStarted = totalStarted;
      const phase = (name: string) => { const current = performance.now(); hooks.observePhase?.(name, current - phaseStarted); phaseStarted = current; };
      const connection = await pool.connect();
      phase("poolAcquire");
      let discardConnection = false;
      try {
        await connection.query("BEGIN ISOLATION LEVEL READ COMMITTED");
        if (hooks.beforeCommit) await connection.query("SET LOCAL transaction_timeout = '10s'");
        phase("beginSql");
        const cached = lastRead;
        const read = async () => (await connection.query<SnapshotRow>(lockedSnapshot, [cached?.version ?? null])).rows[0];
        let row = await read();
        if (!row) {
          await connection.query("INSERT INTO individual_ordering_state (id, snapshot) VALUES (1, $1) ON CONFLICT (id) DO NOTHING", [JSON.stringify(emptyOrderingState())]);
          row = await read();
        }
        if (!row) throw new Error("Snapshot ordini mancante dopo l'inizializzazione.");
        phase("lockedSnapshotSqlAndDecode");

        // Keep the cached document immutable while the callback works on its own draft.
        const original = row.snapshot === null && cached?.version === row.version ? cached.json : JSON.stringify(row.snapshot);
        phase("originalStringify");
        const state: OrderingState = row.snapshot ?? JSON.parse(original);
        phase("draftParse");
        const before: OrderingState = hooks.beforeCommit ? JSON.parse(original) : state;
        phase("beforeParse");
        const result = await work(state);
        phase("domainCallbackAndDecorators");
        const value = structuredClone(result);
        phase("resultClone");
        const updated = JSON.stringify(state);
        phase("updatedStringify");
        let writtenVersion: string | undefined;
        if (updated !== original) {
          const written = await connection.query<{ version: string }>("UPDATE individual_ordering_state SET snapshot = $1, updated_at = now() WHERE id = 1 RETURNING snapshot_version AS version", [updated]);
          writtenVersion = written.rows[0]?.version;
          if (!writtenVersion) throw new Error("Versione snapshot mancante dopo l'aggiornamento.");
        }
        phase("snapshotUpdateSql");
        if (hooks.beforeCommit && updated !== original) await hooks.beforeCommit(connection, { before, after: state, now: new Date() });
        phase("beforeCommitHooks");
        await connection.query("COMMIT");
        phase("commitSql");
        // Populate only after COMMIT. Subsequent reads still ask PostgreSQL for its authoritative version.
        lastRead = writtenVersion ? { version: writtenVersion, json: updated } : { version: row.version, json: original };
        return value;
      } catch (error) {
        try { await connection.query("ROLLBACK"); }
        catch { discardConnection = true; }
        throw error;
      } finally { connection.release(discardConnection); hooks.observePhase?.("total", performance.now() - totalStarted); }
    }
  };
}
