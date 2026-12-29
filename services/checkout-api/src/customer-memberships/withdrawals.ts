import type { WithdrawalConfirmation, WithdrawalContract, WithdrawalReceipt } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
import type { StoredCustomerMembership } from "./contract";

export function withdrawalContracts(member?: StoredCustomerMembership): WithdrawalContract[] {
  if (!member) return [];
  const previous = member.previousContracts ?? [];
  const established = member.contractEstablished ?? member.status !== "pending";
  if (!established && !member.withdrawal) return previous;
  return [{ membershipId: member.id, previous: false, periodStart: member.startsAt, planName: member.plan.name, recurring: member.plan.recurring, receipt: member.withdrawal ?? null }, ...previous];
}

function singleLine(value: string) {
  return value.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ").trim();
}

export function recordWithdrawal(member: StoredCustomerMembership, storeName: string, membershipId: string,
  input: WithdrawalConfirmation, now: () => Date): WithdrawalReceipt {
  if (!input || input.confirm !== true || input.channel !== "profile" || typeof input.name !== "string"
    || !input.name.trim() || input.name.length > 150 || singleLine(input.name) !== input.name.trim()
    || Object.keys(input).some(key => !["name", "expectedActorId", "channel", "confirm"].includes(key))) {
    throw new OrderingError("invalid_input", "Controlla il nome e conferma il recesso.");
  }
  if (input.expectedActorId !== member.customerId) throw new OrderingError("forbidden", "Verifica l’account utilizzato.");
  const contract = withdrawalContracts(member).find(item => item.membershipId === membershipId);
  if (!contract) throw new OrderingError("not_found", "Contratto non trovato.");
  const name = input.name.trim();
  if (contract.receipt) {
    if (contract.receipt.name !== name) throw new OrderingError("idempotency_conflict", "Per questo contratto è già presente una dichiarazione diversa.");
    return structuredClone(contract.receipt);
  }
  const transmittedAt = now().toISOString();
  const text = [
    "Ricevuta della dichiarazione di recesso",
    `Trasmissione: ${transmittedAt} (UTC)`,
    `Sede: ${singleLine(storeName)} (${member.storeId})`,
    `${contract.recurring ? "Abbonamento" : "Card"}: ${singleLine(contract.planName)}`,
    `Contratto: ${membershipId}`,
    `Io, ${name}, dichiaro di recedere dal contratto indicato.`,
    "Ricevuta inviata nell’area personale del profilo.",
    "La sede valuterà gli effetti economici. Nessun rimborso automatico."
  ].join("\n");
  const receipt = { membershipId, storeId: member.storeId, name, transmittedAt, text };
  if (member.id === membershipId) member.withdrawal = receipt;
  else contract.receipt = receipt;
  return structuredClone(receipt);
}
