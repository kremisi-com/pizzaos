import type { CustomerFieldChange } from "@pizzaos/domain";

export type FieldMutation<T> = { [K in keyof T]?: CustomerFieldChange<T[K]> };
export interface FieldEditorSnapshot<T> { value: T | null; status: "loading" | "ready" | "dirty" | "saving" | "saved" | "failed" | "uncertain" | "conflict"; error: string; }
/** Semantic comparison ignores object key order, preserving array order. */
export function equivalent(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => equivalent(value, right[index]));
  const a = left as Record<string, unknown>; const b = right as Record<string, unknown>;
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => Object.hasOwn(b, key) && equivalent(a[key], b[key]));
}

/** One account/resource editor. Original preconditions survive remote reads and uncertain writes. */
export function createFieldEditor<T extends object>(read: () => Promise<T>, write: (input: FieldMutation<T>, baseline: T) => Promise<T>) {
  let snapshot: FieldEditorSnapshot<T> = { value: null, status: "loading", error: "" };
  let baseline: T | null = null;
  let queued: FieldMutation<T> = {};
  let active: FieldMutation<T> | null = null;
  let alive = true; let generation = 0; let running = false;
  const listeners = new Set<() => void>();
  const keys = (value: FieldMutation<T>) => Object.keys(value) as (keyof T)[];
  const update = (value: Partial<FieldEditorSnapshot<T>>) => { if (!alive) return; snapshot = { ...snapshot, ...value }; listeners.forEach(listener => listener()); };
  function confirmed(input: FieldMutation<T>, next: T) {
    if (!snapshot.value || !baseline) return;
    const value = { ...snapshot.value };
    for (const key of Object.keys(next) as (keyof T)[]) {
      const sent = input[key]; const pending = queued[key];
      if (sent && pending && equivalent(pending.expected, sent.expected)) queued[key] = { expected: next[key], value: pending.value };
      if (sent && equivalent(value[key], sent.value) || !sent && equivalent(value[key], baseline[key])) value[key] = next[key];
    }
    generation++; // Ignore reads started before this confirmed write.
    baseline = next; active = null;
    update({ value, status: equivalent(value, next) ? "saved" : "dirty", error: "" });
  }
  async function flush() {
    if (!alive || running || !baseline || active || snapshot.status === "conflict" || snapshot.status === "failed" || snapshot.status === "uncertain") return;
    const input = queued; if (!keys(input).length) return;
    queued = {}; active = input; running = true; update({ status: "saving", error: "" });
    try { const next = await write(input, baseline); if (alive) confirmed(input, next); }
    catch (error) {
      if (alive) {
        const code = error && typeof error === "object" && "code" in error ? error.code : "";
        const uncertain = error && typeof error === "object" && "uncertain" in error ? error.uncertain === true : true;
        update({ status: code === "revision_conflict" ? "conflict" : uncertain ? "uncertain" : "failed",
          error: error instanceof Error ? error.message : "Salvataggio non confermato. Riprova." });
      }
    } finally { running = false; if (alive && !active) void flush(); }
  }
  async function load() {
    const token = ++generation;
    try {
      const next = await read(); if (!alive || token !== generation) return;
      if (!baseline) { baseline = next; update({ value: next, status: "ready", error: "" }); }
      else if (!active && !keys(queued).length && equivalent(snapshot.value, baseline)) { baseline = next; update({ value: next }); }
    } catch (error) { if (alive && token === generation) update({ error: error instanceof Error ? error.message : "Caricamento non riuscito. Riprova.", ...(!baseline ? { status: "failed" as const } : {}) }); }
  }
  return {
    snapshot: () => snapshot,
    committed: () => baseline,
    hasPending: () => Boolean(baseline && (active || keys(queued).length || !equivalent(snapshot.value, baseline))),
    hasChanges<K extends keyof T>(...fields: K[]) {
      const value = snapshot.value; const committed = baseline;
      if (!value || !committed) return false;
      return fields.some(key => {
        const pending = queued[key] ?? active?.[key];
        return !equivalent(value[key], pending ? pending.value : committed[key]);
      });
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    load,
    edit<K extends keyof T>(key: K, value: T[K]) {
      if (!snapshot.value) return;
      update({ value: { ...snapshot.value, [key]: value }, ...(active || ["conflict", "failed", "uncertain"].includes(snapshot.status) ? {} : { status: "dirty" as const }) });
    },
    save<K extends keyof T>(...fields: K[]) {
      if (!baseline || !snapshot.value) return;
      for (const key of fields) {
        const prior = queued[key];
        const expected = prior?.expected ?? baseline[key]; const value = snapshot.value[key];
        if (!active?.[key] && equivalent(expected, value)) { delete queued[key]; continue; }
        queued[key] = { expected, value };
      }
      update({});
      void flush();
    },
    /** A first response explicitly confirms the entire form, including unchecked fields. */
    confirmAll<K extends keyof T>(...fields: K[]) {
      if (!baseline || !snapshot.value || active || running) return;
      for (const key of fields) queued[key] = { expected: baseline[key], value: snapshot.value[key] };
      void flush();
    },
    async retry() {
      if (!alive || running) return;
      if (!baseline) { await load(); return; }
      if (!active) { update({ status: "dirty", error: "" }); await flush(); return; }
      const input = active; running = true; update({ status: "saving", error: "" });
      try {
        const next = await read(); if (!alive) return;
        if (keys(input).every(key => equivalent(next[key], input[key]?.value))) confirmed(input, next);
        else if (keys(input).every(key => equivalent(next[key], input[key]?.expected))) {
          const result = await write(input, baseline); if (alive) confirmed(input, result);
        } else update({ status: "conflict", error: "Il dato è cambiato da un’altra sessione. La tua modifica è conservata." });
      } catch (error) {
        const conflict = error && typeof error === "object" && "code" in error && error.code === "revision_conflict";
        if (alive) update({ status: conflict ? "conflict" : "uncertain", error: error instanceof Error ? error.message : "Non è stato possibile verificare il salvataggio." });
      }
      finally { running = false; if (alive && !active) void flush(); }
    },
    async discardConflict() {
      if (running || snapshot.status !== "conflict") return;
      active = null; queued = {}; baseline = null;
      update({ value: null, status: "loading", error: "" }); await load();
    },
    dispose() { alive = false; generation++; listeners.clear(); }
  };
}
