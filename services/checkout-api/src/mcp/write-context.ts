import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { IndividualStore } from "@pizzaos/domain";
import { OrderingError } from "../ordering-error";
import { canonicalEntityDocument } from "../persistence";

interface WriteContext { storeId: string; actorId: string; creating?: boolean; updatePublished?: boolean }
const writes = new AsyncLocalStorage<WriteContext>();
const localPreviewKey = randomBytes(32);

/** Trusted adapter context. Never deserialized from a tool or HTTP body. */
export function withMcpWrite<T>(context: WriteContext, action: () => T): T {
  return writes.run(context, action);
}

export function isMcpStoreWork(storeId: string): boolean {
  return writes.getStore()?.storeId === storeId;
}

export function mcpStoreWrite(store: IndividualStore | undefined, storeId: string, actorId?: string, operation?: "update-published") {
  const write = writes.getStore();
  if (!write || write.storeId !== storeId || write.actorId !== actorId) return;
  if (!store && !write.creating) throw new OrderingError("not_found", "Sede non trovata.");
  if (store && write.creating) throw new OrderingError("revision_conflict", "Questa sede esiste già. Rileggila prima di continuare.");
  if (store?.acceptingOrders && !(operation === "update-published" && write.updatePublished)) {
    throw new OrderingError("forbidden", "Disattiva gli ordini dal pannello prima di modificare la sede da MCP.");
  }
}

export function mcpFingerprint(value: unknown): string {
  return createHash("sha256").update(canonicalEntityDocument({ value })).digest("hex");
}

export function mcpPreviewSignature(actorId: string, fingerprint: string, signingSecret?: string): string {
  return createHmac("sha256", signingSecret ?? localPreviewKey).update(canonicalEntityDocument({
    purpose: "pizzaos-mcp-menu-import", actorId, fingerprint
  })).digest("hex");
}
