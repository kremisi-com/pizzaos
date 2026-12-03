import type { OrderingRepositoryHooks } from "../postgres-repository";
export function observeBatch(hooks: OrderingRepositoryHooks, operation: "read" | "write", entityKind: string, rows: number) {
  try { hooks.observeEntityBatch?.({ operation, entityKind, rows }); } catch { /* Diagnostics do not control persistence. */ }
}
export function observeDuration(hooks: OrderingRepositoryHooks, phase: string, elapsedMs: number) {
  try { hooks.observePhase?.(phase, elapsedMs); } catch { /* Diagnostics do not control persistence. */ }
}
export function cloneOrderingValue<T>(value: T, hooks: OrderingRepositoryHooks): T {
  const started = performance.now();
  try { return structuredClone(value); } finally { observeDuration(hooks, "entityCloneCpu", performance.now() - started); }
}
export function stringifyOrderingValue(value: unknown, hooks: OrderingRepositoryHooks): string {
  const started = performance.now();
  try { return JSON.stringify(value); } finally { observeDuration(hooks, "entitySerializationCpu", performance.now() - started); }
}
