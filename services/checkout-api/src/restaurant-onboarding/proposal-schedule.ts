import type { Pool } from "pg";
import type { ProposalRecord, ProposalSettings, ProposalUsage } from "@pizzaos/domain";
import { inTransaction, registrationBy } from "./repository";
import type { ProposalOptions } from "./proposal-options";
import { proposalSettings, usageHistory } from "./proposals";
import { paymentRequest } from "./proposal-billing";
import { money, proposalMail } from "./proposal-mail";

const localDay = (now: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(now);
export function aiWarnings(rows: ProposalUsage[], settings: ProposalSettings, canone: number, now: Date) {
  const day = localDay(now),
    month = day.slice(0, 7);
  const yesterday = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
  let cost = 0,
    previous = 0,
    current = 0;
  for (const row of rows) {
    if (row.month === month)
      cost += (row.input * settings.inputPerMillion + row.output * settings.outputPerMillion) / 1e6;
    if (row.day === yesterday) previous += row.input + row.output;
    if (row.day === day) current += row.input + row.output;
  }
  const alerts: string[] = [];
  if (settings.costLimit && cost >= settings.costLimit) alerts.push("Spesa mensile");
  if (settings.sharePercent && canone > 0 && cost * 100 >= canone * settings.sharePercent)
    alerts.push("Incidenza sul canone");
  if (settings.spikePercent && previous > 0 && current * 100 >= previous * (100 + settings.spikePercent))
    alerts.push("Aumento rispetto a ieri");
  return { cost, alerts };
}
async function claimNotice(pool: Pool, id: string, due: string) {
  return inTransaction(pool, async (sql) => {
    const {
      rows: [current]
    } = await sql.query<{ payload: ProposalRecord & { reminder?: string } }>(
      "SELECT payload FROM pizzaos_proposals WHERE id=$1 FOR UPDATE",
      [id]
    );
    const p = current?.payload;
    if (!p?.verified || p.reminder === due) return;
    const r = await registrationBy(sql, "store_id", p.verified.storeId);
    if (
      !r ||
      r.renews === false ||
      r.subscription_id ||
      r.period_ends_at?.toISOString() !== due ||
      r.commercial?.proposal?.id !== id ||
      (r.commercial.method === "trial" && p.terms.request === "manual")
    )
      return;
    p.reminder = due;
    p.paymentDelivery = "uncertain";
    await sql.query("UPDATE pizzaos_proposals SET payload=$2,revision=revision+1 WHERE id=$1", [id, p]);
    return { p, settings: (await proposalSettings(sql)).settings };
  });
}
export async function runProposalSchedule(options: ProposalOptions) {
  const { pool, email } = options;

  const now = new Date();
  const due = await pool.query<{
    id: string;
    end_at: Date;
  }>(`SELECT commercial->'proposal'->>'id' AS id,period_ends_at AS end_at
    FROM pizzaos_restaurant_onboarding WHERE commercial ? 'proposal' AND period_ends_at<=clock_timestamp()
      AND subscription_id IS NULL AND renews IS NOT FALSE`);
  for (const row of due.rows) {
    const stamp = row.end_at.toISOString();
    const notice = await claimNotice(pool, row.id, stamp);
    if (!notice) continue;
    const status = await paymentRequest(options, notice.p, notice.settings).catch(() => "failed");
    await pool.query(
      `UPDATE pizzaos_proposals SET payload=jsonb_set(payload,'{paymentDelivery}',to_jsonb($2::text))
      WHERE id=$1 AND payload->>'reminder'=$3`,
      [row.id, status, stamp]
    );
  }
  const { settings } = await proposalSettings(pool);
  if (!settings.alertEmail || !options.superadminEmails.includes(settings.alertEmail.toLowerCase())) return;
  const usage = await usageHistory(pool);
  const stores = await pool.query<{
    id: string;
    name: string;
    cents: number;
  }>(`SELECT store_id AS id,details->>'restaurantName' AS name,
    (commercial->>'amountCents')::integer AS cents FROM pizzaos_restaurant_onboarding`);
  const alerts = stores.rows.flatMap((store) => {
    const result = aiWarnings(
      usage.filter((row) => row.storeId === store.id),
      settings,
      store.cents,
      now
    );
    return result.alerts.map((message) => store.name + " · " + message + " · " + money(result.cost) + " stimati");
  });
  if (!alerts.length) return;
  const day = localDay(now);
  const claimed = await pool.query(
    `INSERT INTO pizzaos_proposals VALUES('alerts',1,$1)
    ON CONFLICT(id) DO UPDATE SET revision=pizzaos_proposals.revision+1,payload=excluded.payload
      WHERE pizzaos_proposals.payload->>'day'<>$2`,
    [{ day }, day]
  );
  if (claimed.rowCount) await proposalMail(email, settings.alertEmail, "Avvisi consumo AI PizzaOS", alerts.join("\n"));
}
