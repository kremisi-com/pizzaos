import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { IndividualActor, ProposalRecord } from "@pizzaos/domain";
import { inTransaction, registrationBy, type CommercialTerms } from "./repository";
import { trialLocation } from "./commercial";
import { proposalEdition } from "./agreements";
import { changed } from "./proposal-input";

export async function availableProposals(pool: Pool, actor: IndividualActor) {
  return (
    await pool.query<{ id: string; name: string; plan: string }>(
      `SELECT id,payload->'profile'->>'restaurantName' AS name,payload->>'planName' AS plan
    FROM pizzaos_proposals WHERE payload->>'state'='accepted' AND lower(payload->>'recipient')=lower($1)
      AND (payload->>'storeId'='' OR EXISTS(SELECT 1 FROM pizzaos_restaurant_onboarding r
        WHERE r.id=pizzaos_proposals.id AND NOT r.provisioned AND r.owner_id=$2)) AND NOT payload ? 'verified'`,
      [actor.email, actor.id]
    )
  ).rows;
}
export async function reserveProposal(pool: Pool, actor: IndividualActor, id: string) {
  return inTransaction(pool, async (sql) => {
    const {
      rows: [row]
    } = await sql.query<{ payload: ProposalRecord }>("SELECT payload FROM pizzaos_proposals WHERE id=$1 FOR UPDATE", [
      id
    ]);
    const p = row?.payload;
    if (!p?.proof || p.recipient.toLowerCase() !== actor.email.toLowerCase() || p.verified) changed();
    const existing = await registrationBy(sql, "id", id);
    if (existing) {
      if (
        existing.owner_id !== actor.id ||
        existing.store_id !== p.storeId ||
        existing.owner_email.toLowerCase() !== actor.email.toLowerCase()
      )
        changed();
      return existing;
    }
    if (p.storeId) changed();
    const { firstName, lastName, phone, restaurantName, address } = p.profile;
    const location = trialLocation(address);
    if (!location) changed();
    await sql.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["trial:" + location]);
    const previous = await sql.query<{ address: string }>(
      "SELECT details->>'address' AS address FROM pizzaos_restaurant_onboarding WHERE commercial IS NULL"
    );
    if (previous.rows.some((item) => item.address && trialLocation(item.address) === location))
      changed("Sede già registrata. Contatta l’assistenza.");
    if ((await proposalEdition(sql)).version !== p.edition?.version) changed();
    const storeId = randomUUID();
    const terms: CommercialTerms = {
      revision: randomUUID(),
      plan: p.terms.plan,
      initialPlan: p.terms.plan,
      amountCents: p.terms.monthly,
      names: { essential: "Essential", grow: "Grow", [p.terms.plan]: p.planName },
      prices: { essential: 0, grow: 0, [p.terms.plan]: p.terms.monthly },
      method: "trial",
      startedAt: "",
      trialEndsAt: "",
      awaitingVerification: true
    };
    const saved = await sql.query(
      `INSERT INTO pizzaos_restaurant_onboarding
      (id,owner_id,owner_email,details,store_id,trial_location,commercial,subscription_status)
      VALUES($1,$2,$3,$4,$5,$6,$7,'active') ON CONFLICT DO NOTHING`,
      [
        id,
        actor.id,
        actor.email.toLowerCase(),
        { firstName, lastName, phone, restaurantName, address },
        storeId,
        location,
        terms
      ]
    );
    if (!saved.rowCount) changed("Sede già registrata. Contatta l’assistenza.");
    await sql.query("UPDATE pizzaos_proposals SET payload=$2,revision=revision+1 WHERE id=$1", [
      id,
      { ...p, storeId, binding: { registration: id, owner: actor.id } }
    ]);
    return (await registrationBy(sql, "id", id))!;
  });
}
