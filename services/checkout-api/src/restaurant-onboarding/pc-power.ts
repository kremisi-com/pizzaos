import { defaultPowerPlan, powerReasons, type IndividualActor, type PowerChange,
  type PowerContact, type PowerPlan, type PowerState } from "@pizzaos/domain";
import type { Pool } from "pg";
import { z } from "zod";
import { OrderingError } from "../ordering-service";
import { agentTransaction } from "./agent-runs";

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const fields = z.strictObject({
  enabled: z.boolean(), wake: clock, start: clock, idle: z.int().min(1).max(720),
  warning: z.int().min(30).max(300), interval: z.int().min(5).max(120), cutoff: z.int().min(15).max(240)
});
const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const planSchema = fields.refine(p => minutes(p.wake) >= 180 && minutes(p.start) > minutes(p.wake)
  && 1440 - minutes(p.start) + minutes(p.wake) >= p.cutoff && p.interval * 60 > p.warning);
export const powerInput = z.union([
  z.strictObject({ expected: planSchema, patch: fields.partial().refine(p => Object.keys(p).length > 0) }),
  z.strictObject({ night: z.iso.date(), hold: z.boolean(), expected: z.boolean() })
]);
export const contactInput = z.strictObject({
  observedAt: z.iso.datetime({ precision: 3 }), reason: z.enum(powerReasons), revision: z.int().nonnegative()
});

type Publisher = { digest: string; emails: string[] };
type Row = { plan: PowerPlan; revision: number; held: string | null; contact: PowerContact | null };
function conflict(): never {
  throw new OrderingError("revision_conflict", "Lo stato è cambiato. Verifica prima di riprovare.");
}

export function pcPower(pool: Pool, actor: IndividualActor, change?: PowerChange): Promise<PowerState>;
export function pcPower(pool: Pool, actor: Publisher, change: PowerContact): Promise<PowerState>;
export function pcPower(pool: Pool, actor: IndividualActor | Publisher, change?: PowerChange | PowerContact) {
  return agentTransaction(pool, actor, async db => {
    if (("digest" in actor) !== Boolean(change && "observedAt" in change)) {
      throw new OrderingError("forbidden", "Accesso riservato.");
    }
    const { rows: [row] } = await db.query<Row>(
      "SELECT plan,revision,to_char(hold_date,'YYYY-MM-DD') AS held,contact FROM pizzaos_agent_power");
    const plan = planSchema.parse(row ? row.plan : defaultPowerPlan);
    let revision = row?.revision ?? 1;
    let held = row?.held ?? null;
    let contact = row?.contact ?? null;
    if (change && "patch" in change) {
      const keys = Object.keys(change.patch) as (keyof PowerPlan)[];
      if (keys.some(key => plan[key] !== change.expected[key])) conflict();
      const next = planSchema.safeParse({ ...plan, ...change.patch });
      if (!next.success) throw new OrderingError("invalid_input", "Verifica gli orari, l’intervallo e il preavviso.");
      Object.assign(plan, next.data);
      revision++;
    }
    const { rows: [snapshot] } = await db.query<{ now: Date; busy: boolean; night: string }>(
      `WITH t AS (SELECT clock_timestamp() AS instant)
       SELECT instant AS now, EXISTS(SELECT 1 FROM pizzaos_agent_runs WHERE result IS NULL) AS busy,
         to_char((instant AT TIME ZONE 'Europe/Rome') - $1::time + interval '1 day','YYYY-MM-DD') AS night FROM t`,
      [plan.wake]);
    const { now, busy, night } = snapshot;
    if (change && "observedAt" in change) {
      const observed = Date.parse(change.observedAt);
      if (Math.abs(now.getTime() - observed) > 20000 || change.revision > revision ||
        (contact && contact.observedAt >= change.observedAt)) conflict();
      contact = change;
    } else if (change && "night" in change) {
      if (night !== change.night || change.expected !== (held === night)) conflict();
      held = change.hold ? night : null;
      revision++;
    }
    if (change) {
      await db.query(`INSERT INTO pizzaos_agent_power(revision,plan,hold_date,contact) VALUES ($1,$2,$3,$4)
        ON CONFLICT (singleton) DO UPDATE SET revision=$1,plan=$2,hold_date=$3,contact=$4`,
      [revision, plan, held, contact]);
    }
    return { plan, revision, night, hold: held === night, busy, contact, now: now.toISOString() };
  });
}
