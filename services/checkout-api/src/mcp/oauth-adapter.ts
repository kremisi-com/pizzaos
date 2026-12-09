import { createHash } from "node:crypto";
import { errors, type Adapter, type AdapterPayload } from "oidc-provider";
import type { Pool } from "pg";

const protectedIds = new Set(["AccessToken", "RefreshToken", "AuthorizationCode"]);
const digest = (id: string) => createHash("sha256").update(id).digest("hex");

export function createOAuthAdapter(pool: Pick<Pool, "query">, kind: string): Adapter {
  const key = (id: string) => protectedIds.has(kind) ? digest(id) : id;

  return {
    async upsert(id, payload, expiresIn) {
      const document = { ...payload };
      if (protectedIds.has(kind)) delete document.jti;
      const expiry = payload.exp ?? Math.floor(Date.now() / 1000) + (expiresIn ?? 3600);
      await pool.query(`INSERT INTO pizzaos_mcp_oauth_records(kind,id,document,expires_at) VALUES($1,$2,$3,to_timestamp($4))
        ON CONFLICT(kind,id) DO UPDATE SET document=EXCLUDED.document,expires_at=EXCLUDED.expires_at`,
      [kind, key(id), JSON.stringify(document), expiry]);
    },
    async find(id) {
      const { rows } = await pool.query<{ document: AdapterPayload }>(
        "SELECT document FROM pizzaos_mcp_oauth_records WHERE kind=$1 AND id=$2 AND expires_at>now()",
        [kind, key(id)]);
      return rows[0] ? { ...rows[0].document, jti: id } : undefined;
    },
    async findByUid(uid) {
      const { rows } = await pool.query<{ document: AdapterPayload }>(
        "SELECT document FROM pizzaos_mcp_oauth_records WHERE kind=$1 AND document->>'uid'=$2 AND expires_at>now()",
        [kind, uid]);
      return rows[0]?.document;
    },
    async findByUserCode() { return undefined; },
    async consume(id) {
      const { rowCount } = await pool.query(`UPDATE pizzaos_mcp_oauth_records
        SET document=jsonb_set(document,'{consumed}',to_jsonb(floor(extract(epoch from now()))::bigint))
        WHERE kind=$1 AND id=$2 AND expires_at>now() AND NOT document ? 'consumed'`, [kind, key(id)]);
      if (rowCount !== 1) throw new errors.InvalidGrant("Concessione già usata o scaduta.");
    },
    async destroy(id) {
      await pool.query("DELETE FROM pizzaos_mcp_oauth_records WHERE kind=$1 AND id=$2", [kind, key(id)]);
    },
    async revokeByGrantId(grantId) {
      await pool.query("DELETE FROM pizzaos_mcp_oauth_records WHERE kind=$1 AND document->>'grantId'=$2", [kind, grantId]);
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
