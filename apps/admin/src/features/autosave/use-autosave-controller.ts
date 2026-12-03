"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createAutosaveController } from "./controller";
import type { AutosaveController, AutosaveSnapshot, SaveAdapter } from "./types";

/** The owner keys its editor by resource; adapter callbacks always use the latest render. */
export function useAutosaveController<T, C>(initial: T, adapter: SaveAdapter<T, C>): {
  controller: AutosaveController<T>;
  snapshot: AutosaveSnapshot<T>;
} {
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;
  const [controller] = useState(() => createAutosaveController(initial, {
    same: (left: T, right: T) => adapterRef.current.same(left, right),
    changes: (baseline: T, draft: T) => adapterRef.current.changes(baseline, draft),
    save: (changes: C) => adapterRef.current.save(changes),
    rebase: (local: T, submitted: T, confirmed: T) => adapterRef.current.rebase(local, submitted, confirmed),
    canSave: () => adapterRef.current.canSave?.() ?? true,
    classify: (error: unknown) => adapterRef.current.classify?.(error) ?? "failed",
    reconcile: (baseline: T, submitted: T, changes: C) => {
      const reconcile = adapterRef.current.reconcile;
      return reconcile ? reconcile(baseline, submitted, changes) : Promise.reject(new Error("Verifica del salvataggio non disponibile."));
    }
  }));
  const lifetime = useRef({ generation: 0 });
  useEffect(() => {
    const mounted = lifetime.current;
    const activeGeneration = ++mounted.generation;
    return () => {
      // StrictMode immediately sets the effect up again; only a real unmount disposes.
      queueMicrotask(() => {
        if (mounted.generation === activeGeneration) controller.dispose();
      });
    };
  }, [controller]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { controller, snapshot };
}
