"use client";

import { useEffect, useRef } from "react";
import { useAutosaveController } from "../autosave";
import { useUnsavedChanges } from "../unsaved-changes";

/** Object key order is immaterial; array order remains meaningful. */
export function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right)
    && left.length === right.length && left.every((value, index) => sameValue(value, right[index]));
  const a = left as Record<string, unknown>; const b = right as Record<string, unknown>;
  const keys = Object.keys(a); return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameValue(a[key], b[key]));
}
export const failureMessage = (error: unknown) => error instanceof Error ? error.message : "Operazione non riuscita. Riprova.";
function classify(error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  return code === "revision_conflict" ? "conflict" as const
    : code === "invalid_input" || code === "forbidden" || code === "unauthorized" || code === "not_found" ? "failed" as const : "uncertain" as const;
}

/** Domain adapter over the app's shared autosave lifecycle. Never rebases conflicting fields. */
export function useCommercialDraft<T extends { revision: number }, C>(initial: T, options: {
  keys: readonly (keyof T)[]; valid(value: T): boolean;
  command(baseline: T, draft: T, requestId: string): C;
  save(input: C): Promise<T>; load(): Promise<T | null>;
  hasIdentity(value: T): boolean;
}) {
  const requestId = useRef("");
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  if (!requestId.current) requestId.current = crypto.randomUUID();
  const draft = useRef(initial);
  const same = (left: T, right: T) => options.keys.every(key => sameValue(left[key], right[key]));
  const result = useAutosaveController<T, C>(initial, {
    same,
    changes: (baseline, value) => same(baseline, value) ? null : options.command(baseline, value, requestId.current),
    canSave: () => options.valid(draft.current),
    save: options.save,
    classify,
    rebase: (local, submitted, confirmed) => {
      const merged = { ...confirmed };
      for (const key of options.keys) if (!sameValue(local[key], submitted[key])) {
        if (!sameValue(confirmed[key], submitted[key])) throw Object.assign(new Error("Il campo è cambiato durante il salvataggio. La bozza è conservata."), { code: "revision_conflict" });
        merged[key] = local[key];
      }
      return merged;
    },
    reconcile: async (baseline, submitted, command) => {
      const remote = await options.load();
      if (!active.current) throw new Error("L'editor è stato chiuso. Nessuna nuova richiesta è stata inviata.");
      if (!options.hasIdentity(baseline)) {
        // A read precedes replay of the exact idempotent creation command.
        return { kind: "confirmed", value: await options.save(command) };
      }
      if (!remote) return { kind: "conflict", error: new Error("La risorsa non è più disponibile. La bozza è conservata.") };
      if (same(remote, submitted)) return { kind: "confirmed", value: remote };
      if (same(remote, baseline) && remote.revision === baseline.revision) return { kind: "unapplied" };
      return { kind: "conflict", error: new Error("La risorsa è stata modificata da un altro operatore. La bozza è conservata.") };
    }
  });
  draft.current = result.snapshot.draft;
  useUnsavedChanges(result.snapshot.hasUnsavedChanges);
  useEffect(() => { result.controller.receiveRemote(initial); }, [initial, result.controller]);
  function change<K extends keyof T>(key: K, value: T[K], immediate = false) {
    const next = { ...result.controller.getSnapshot().draft, [key]: value }; draft.current = next;
    if (immediate) result.controller.enqueue(next); else result.controller.setDraft(next);
  }
  return { ...result, change, flush: () => result.controller.enqueue(result.controller.getSnapshot().draft) };
}
