import type { OrderingSelection, OrderingRequestSelection } from "../ordering-selection";
import { hash } from "../group-fingerprint";
import type { GroupAccess } from "./group-participants";

export function principals(access: GroupAccess): string[] {
  return [...new Set([...(access.actor ? [`actor:${access.actor.id}`] : []), ...(access.capability ? [`guest:${hash(access.capability)}`] : [])])];
}
export function groupSelection(access: GroupAccess, groupId: string, operation: Extract<OrderingSelection, { kind: "group" }>["operation"], key?: string): Extract<OrderingSelection, { kind: "group" }> {
  const keys = principals(access);
  let collection: OrderingRequestSelection["collection"] | undefined;
  if (operation === "join") collection = "groupJoins";
  if (operation === "transfer") collection = "groupTransfers";
  if (operation === "leave" || operation === "cancel") collection = "groupTransitions";
  if (operation === "refund") collection = "groupRefundRequests";
  const requests: OrderingRequestSelection[] = [];
  if (key && collection) {
    const requestKeys = collection === "groupRefundRequests" ? access.actor ? [hash([access.actor.id, key])] : [] : keys.map(principal => hash([principal, key]));
    for (const requestKey of requestKeys) requests.push({ collection, key: requestKey });
  }
  return { kind: "group", operation, groupId, actorId: access.actor?.id, actorEmail: access.actor?.email, principals: keys, requests, networkKey: access.networkKey };
}
