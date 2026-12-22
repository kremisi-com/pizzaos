import { createHash } from "node:crypto";
import { errors, type Adapter, type AdapterPayload } from "oidc-provider";
import type { Pool } from "pg";
import { dotClientId } from "./dot-connections";

const protectedIds = new Set(["AccessToken", "RefreshToken", "AuthorizationCode"]);
const digest = (id: string) => createHash("sha256").update(id).digest("hex");

export function createOAuthAdapter(
  database: () => Pick<Pool, "query">,
  kind: string,
  lockGrant?: (grantId: string) => Promise<void>,
  audience = ""
): Adapter {
  const recordKind = audience + kind;
  const key = (id: string) => protectedIds.has(kind) ? digest(id) : id;

  return {
    async upsert(id, payload, expiresIn) {
      const document = { ...payload };
      if (protectedIds.has(kind)) delete document.jti;
      const expiry = payload.exp ?? Math.floor(Date.now() / 1000) + (expiresIn ?? 3600);
      await database().query(`INSERT INTO pizzaos_mcp_oauth_records(kind,id,document,expires_at) VALUES($1,$2,$3,to_timestamp($4))
        ON CONFLICT(kind,id) DO UPDATE SET document=EXCLUDED.document,expires_at=EXCLUDED.expires_at`,
      [recordKind, key(id), JSON.stringify(document), expiry]);
    },
    async find(id) {
      const read = () => database().query<{ document: AdapterPayload }>(
        "SELECT document FROM pizzaos_mcp_oauth_records WHERE kind=$1 AND id=$2 AND expires_at>clock_timestamp()",
        [recordKind, key(id)]);
      let { rows: [record] } = await read();
      if (lockGrant && protectedIds.has(kind) && (audience === "Customer:" || record?.document.clientId === dotClientId) && record?.document.grantId) {
        await lockGrant(record.document.grantId);
        ({ rows: [record] } = await read());
      }
      return record ? { ...record.document, jti: id } : undefined;
    },
    async findByUid(uid) {
      const { rows } = await database().query<{ document: AdapterPayload }>(
        "SELECT document FROM pizzaos_mcp_oauth_records WHERE kind=$1 AND document->>'uid'=$2 AND expires_at>now()",
        [recordKind, uid]);
      return rows[0]?.document;
    },
    async findByUserCode() { return undefined; },
    async consume(id) {
      const { rowCount } = await database().query(`WITH target AS (
        SELECT token.id, token.document, COALESCE(binding.expires_at, token.expires_at) AS retention
        FROM pizzaos_mcp_oauth_records token
        LEFT JOIN pizzaos_mcp_oauth_records binding ON token.kind='RefreshToken' AND token.document->>'clientId'=$3
          AND binding.kind='McpDotConnection' AND binding.id=token.document->>'grantId'
        WHERE token.kind=$1 AND token.id=$2
      )
      UPDATE pizzaos_mcp_oauth_records record
        SET document=record.document || jsonb_build_object('consumed',floor(extract(epoch from clock_timestamp()))::bigint)
          || CASE WHEN record.kind='RefreshToken' AND record.document->>'clientId'=$3
            THEN jsonb_build_object('exp',floor(extract(epoch from target.retention))::bigint) ELSE '{}'::jsonb END,
          expires_at=target.retention
        FROM target
        WHERE record.kind=$1 AND record.id=target.id AND record.expires_at>clock_timestamp() AND NOT record.document ? 'consumed'`,
      [recordKind, key(id), dotClientId]);
      if (rowCount !== 1) throw new errors.InvalidGrant("Concessione già usata o scaduta.");
    },
    async destroy(id) {
      await database().query("DELETE FROM pizzaos_mcp_oauth_records WHERE kind=$1 AND id=$2", [recordKind, key(id)]);
    },
    async revokeByGrantId(grantId) {
      await database().query("DELETE FROM pizzaos_mcp_oauth_records WHERE kind=$1 AND document->>'grantId'=$2", [recordKind, grantId]);
    }
  };
}

export async function collectExpiredOAuthRecords(pool: Pick<Pool, "query">): Promise<void> {
  await pool.query(`WITH expired AS (
    SELECT kind,id FROM pizzaos_mcp_oauth_records WHERE expires_at<=now()
    ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
  )
  DELETE FROM pizzaos_mcp_oauth_records r USING expired
  WHERE r.kind=expired.kind AND r.id=expired.id`);
}
