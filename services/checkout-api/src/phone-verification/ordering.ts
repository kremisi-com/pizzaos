import type { PoolClient } from "pg";
import type { OrderingState } from "../ordering-contract";
import type { OrderingTransactionContext } from "../postgres-repository";
import { OrderingError } from "../ordering-error";
import { normalizePhone } from "./phone";

interface FrozenGroup { frozen?: { actor: { id: string }; input: { phone: string } }; }
function groups(state: OrderingState): Record<string, FrozenGroup> {
  return (state as OrderingState & { groups?: Record<string, FrozenGroup> }).groups ?? {};
}
/** Account contact is checked under its write lock in the authoritative order transaction. */
export async function assertNewCheckoutContacts(connection: PoolClient, context: OrderingTransactionContext): Promise<void> {
  const checks = new Map<string, string>();
  const beforeGroups = groups(context.before); const afterGroups = groups(context.after);
  for (const [id, group] of Object.entries(afterGroups)) {
    if (group.frozen && !beforeGroups[id]?.frozen) checks.set(group.frozen.actor.id, group.frozen.input.phone);
  }
  for (const [id, order] of Object.entries(context.after.orders)) {
    if (context.before.orders[id]) continue;
    // A staff-created guest has no account contact. Online checkout cannot supply operator metadata.
    if (order.operator && order.customerId === "guest:" + id && order.operator.actorId) continue;
    // Frozen groups already passed this guard at creation; recover their original snapshot.
    if (order.settlement?.groupId && beforeGroups[order.settlement.groupId]?.frozen) continue;
    checks.set(order.customerId, order.contact.phone);
  }
  // Stable lock ordering also supports future commands creating more than one account's resource.
  for (const [customerId, phone] of [...checks.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    await connection.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [`customer-profile:${customerId}`]);
    const saved = (await connection.query<{ phone: string; verification_status: string }>("SELECT phone,verification_status FROM customer_ordering_contacts WHERE customer_id=$1", [customerId])).rows[0];
    let matches = saved?.phone === phone;
    if (!matches && saved?.verification_status === "verified") {
      try { matches = normalizePhone(phone) === saved.phone; } catch { matches = false; }
    }
    if (!saved || !matches || !["legacy", "verified"].includes(saved.verification_status)) throw new OrderingError("invalid_input", "Conferma un telefono verificato nel tuo account prima di ordinare.");
  }
}
