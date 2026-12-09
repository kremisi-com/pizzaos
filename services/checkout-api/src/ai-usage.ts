import type { PlatformAiUsage } from "@pizzaos/domain";
import type { Pool } from "pg";

export interface AiTokenUsage { input: number; output: number; total: number }
export interface AiUsageMeter {
  beforeSend(model: string): Promise<void>;
  received(usage: AiTokenUsage): Promise<void>;
}

export function meterAiRequest(pool: Pool, request: {
  id: string; storeId: string; action: string; provider: string;
}, now: () => Date): AiUsageMeter {
  return {
    async beforeSend(model) {
      await pool.query(`INSERT INTO pizzaos_ai_requests (id,store_id,action,provider,model,sent_at)
        VALUES ($1,$2,$3,$4,$5,$6)`, [request.id, request.storeId, request.action, request.provider, model, now()]);
    },
    async received(usage) {
      await pool.query(`UPDATE pizzaos_ai_requests SET input_tokens=$2,output_tokens=$3,total_tokens=$4
        WHERE id=$1 AND total_tokens IS NULL`, [request.id, usage.input, usage.output, usage.total]);
    }
  };
}

export async function readPlatformAiUsage(pool: Pool, now: Date): Promise<PlatformAiUsage> {
  const { rows: [row] } = await pool.query<{
    month: string; tracking_since: Date; input: string; output: string; total: string; unmeasured: string;
  }>(`
    WITH period AS (SELECT date_trunc('month', $1::timestamptz AT TIME ZONE 'Europe/Rome') AS start_date)
    SELECT to_char(start_date,'YYYY-MM') AS month, tracking_since,
      COALESCE(sum(input_tokens),0)::text AS input, COALESCE(sum(output_tokens),0)::text AS output,
      COALESCE(sum(total_tokens),0)::text AS total, count(r.id) FILTER (WHERE total_tokens IS NULL)::text AS unmeasured
    FROM pizzaos_ai_tracking CROSS JOIN period
    LEFT JOIN pizzaos_ai_requests r ON r.sent_at >= start_date AT TIME ZONE 'Europe/Rome'
      AND r.sent_at < (start_date + interval '1 month') AT TIME ZONE 'Europe/Rome'
    GROUP BY start_date, tracking_since
  `, [now]);
  if (!row) throw new Error("Rilevazione AI non configurata.");
  return { month: row.month, trackingSince: row.tracking_since.toISOString(), inputTokens: Number(row.input),
    outputTokens: Number(row.output), totalTokens: Number(row.total), unmeasuredRequests: Number(row.unmeasured) };
}
