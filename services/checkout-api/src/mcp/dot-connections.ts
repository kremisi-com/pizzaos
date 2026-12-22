import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { OrderingTransactionContext } from "../postgres-repository";

export const dotAbsoluteSeconds = 30 * 24 * 60 * 60;
export const dotIdleSeconds = 7 * 24 * 60 * 60;
export const dotClientId = "https://chatgpt.com/oauth/client.json";

type Revocation = "disconnect" | "oauth_revocation" | "refresh_reuse" | "permission_lost";
type AuditEvent = Revocation | "consent" | "refresh";
interface Connection {
  accountId: string;
  storeId: string;
  clientId: typeof dotClientId;
  revoked?: Revocation;
}
interface Transaction {
  database: PoolClient;
  keepRevocation: boolean;
}

/** Enlisted in the canonical ordering writer before a membership removal commits. */
export async function revokeDotConnectionsForRemovedAccess(
  database: Pick<PoolClient, "query">,
  { before, after }: OrderingTransactionContext,
  superadminEmails: readonly string[]
): Promise<void> {
  const administrators = new Set(superadminEmails.map(email => email.trim().toLowerCase()));
  const membershipKey = ({ storeId, email }: { storeId: string; email: string }) => JSON.stringify([storeId, email.toLowerCase()]);
  const remaining = new Set(after.memberships.map(membershipKey));
  const removed = before.memberships.filter(item => !remaining.has(membershipKey(item)) && !administrators.has(item.email.toLowerCase()));
  const removedStores = Object.keys(before.stores).filter(storeId => !Object.hasOwn(after.stores, storeId));
  if (!removed.length && !removedStores.length) return;
  await database.query(`WITH removed_accounts AS (
    SELECT u.id::text AS account_id, membership."storeId" AS store_id
    FROM jsonb_to_recordset($1::jsonb) AS membership(email text,"storeId" text)
    JOIN users u ON lower(u.email)=lower(membership.email)
  ), revoked AS (
    UPDATE pizzaos_mcp_oauth_records connection SET document=document || '{"revoked":"permission_lost"}'::jsonb
    WHERE kind='McpDotConnection' AND expires_at>clock_timestamp() AND NOT document ? 'revoked'
    AND (document->>'storeId'=ANY($2::text[]) OR EXISTS (
      SELECT 1 FROM removed_accounts
      WHERE account_id=connection.document->>'accountId' AND store_id=connection.document->>'storeId'
    ))
    RETURNING id,document
  )
  INSERT INTO pizzaos_mcp_oauth_records(kind,id,document,expires_at)
  SELECT 'McpDotAudit',gen_random_uuid()::text,jsonb_build_object(
    'grantId',id,'accountId',document->>'accountId','storeId',document->>'storeId','clientId',document->>'clientId',
    'event','permission_lost','at',clock_timestamp()),now()+interval '30 days'
  FROM revoked`, [JSON.stringify(removed), removedStores]);
}

export function createDotConnections(pool: Pool) {
  const transaction = new AsyncLocalStorage<Transaction>();
  const database = () => transaction.getStore()?.database ?? pool;

  async function atomic<T>(work: () => Promise<T>, succeeded: () => boolean = () => true): Promise<T> {
    const client = await pool.connect();
    const context: Transaction = { database: client, keepRevocation: false };
    let failed = false;
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL transaction_timeout='10s'");
      const result = await transaction.run(context, work);
      const commit = succeeded() || context.keepRevocation;
      const outcome = await client.query(commit ? "COMMIT" : "ROLLBACK");
      if (commit && outcome.command !== "COMMIT") throw new Error("Transazione OAuth non confermata.");
      return result;
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      client.release(failed);
    }
  }

  async function audit(grantId: string, connection: Connection, event: AuditEvent) {
    const { accountId, storeId, clientId } = connection;
    await database().query(
      `INSERT INTO pizzaos_mcp_oauth_records(kind,id,document,expires_at)
       VALUES ('McpDotAudit',$1,$2,now()+interval '30 days')`,
      [randomUUID(), JSON.stringify({ grantId, accountId, storeId, clientId, event, at: new Date().toISOString() })]
    );
  }

  async function find(grantId: string, lock = false): Promise<Connection | undefined> {
    const { rows } = await database().query<{ document: Connection }>(
      `SELECT document FROM pizzaos_mcp_oauth_records
       WHERE kind='McpDotConnection' AND id=$1 AND expires_at>clock_timestamp()
       AND (document->>'idleUntil')::bigint>extract(epoch FROM clock_timestamp())${lock ? " FOR UPDATE" : ""}`,
      [grantId]
    );
    return rows[0]?.document;
  }

  async function revoke(grantId: string, reason: Revocation, accountId?: string): Promise<void> {
    if (!transaction.getStore()) return atomic(() => revoke(grantId, reason, accountId));
    const { rows } = await database().query<{ document: Connection }>(
      `UPDATE pizzaos_mcp_oauth_records SET document=document || jsonb_build_object('revoked',$2::text)
       WHERE kind='McpDotConnection' AND id=$1 AND NOT document ? 'revoked'
       AND ($3::text IS NULL OR document->>'accountId'=$3)
       RETURNING document`,
      [grantId, reason, accountId ?? null]
    );
    if (!rows[0]) return;
    await audit(grantId, rows[0].document, reason);
    const context = transaction.getStore();
    if (context) context.keepRevocation = true;
  }

  return {
    database, atomic, find, revoke,
    async lockCustomerGrant(grantId: string) {
      const current = transaction.getStore();
      if (current) await current.database.query(
        "SELECT id FROM pizzaos_mcp_oauth_records WHERE kind='Customer:McpAuthBinding' AND id=$1 FOR UPDATE", [grantId]);
    },
    async revokeCustomerGrant(grantId: string) {
      await database().query("DELETE FROM pizzaos_mcp_oauth_records WHERE kind='Customer:McpAuthBinding' AND id=$1", [grantId]);
      const current = transaction.getStore();
      if (current) current.keepRevocation = true;
    },
    async lockTokenGrant(grantId: string) {
      if (transaction.getStore()) await find(grantId, true);
    },
    async claimConsent(uid: string, namespace = ""): Promise<boolean> {
      const { rowCount } = await database().query(
        `SELECT 1 FROM pizzaos_mcp_oauth_records WHERE kind=$2 AND id=$1
           AND expires_at>clock_timestamp() AND NOT document ? 'result' FOR UPDATE`,
        [uid, namespace + "Interaction"]
      );
      return rowCount === 1;
    },
    async create(grantId: string, accountId: string, storeId: string) {
      const connection = { accountId, storeId, clientId: dotClientId } as const;
      await database().query(
        `INSERT INTO pizzaos_mcp_oauth_records(kind,id,document,expires_at)
         VALUES ('McpDotConnection',$1,$2::jsonb || jsonb_build_object(
           'idleUntil',floor(extract(epoch FROM now()))::bigint+$3::integer),
           now()+$4::integer*interval '1 second')`,
        [grantId, JSON.stringify(connection), dotIdleSeconds, dotAbsoluteSeconds]
      );
      await audit(grantId, connection, "consent");
    },
    async extend(grantId: string, reportRefresh: boolean): Promise<boolean> {
      const { rows } = await database().query<{ document: Connection }>(
        `UPDATE pizzaos_mcp_oauth_records SET document=jsonb_set(document,'{idleUntil}',
           to_jsonb(floor(extract(epoch FROM clock_timestamp()))::bigint+$2::integer))
         WHERE kind='McpDotConnection' AND id=$1 AND NOT document ? 'revoked' AND expires_at>clock_timestamp()
         AND (document->>'idleUntil')::bigint>extract(epoch FROM clock_timestamp())
         RETURNING document`,
        [grantId, dotIdleSeconds]
      );
      if (!rows[0]) return false;
      if (reportRefresh) await audit(grantId, rows[0].document, "refresh");
      return true;
    },
    async list(accountId: string) {
      const { rows } = await pool.query<{ id: string; storeId: string }>(
        `SELECT id,document->>'storeId' AS "storeId" FROM pizzaos_mcp_oauth_records
         WHERE kind='McpDotConnection' AND document->>'accountId'=$1
         AND NOT document ? 'revoked' AND expires_at>now() AND (document->>'idleUntil')::bigint>extract(epoch FROM now())
         ORDER BY document->>'storeId',expires_at DESC`,
        [accountId]
      );
      return rows;
    }
  };
}
