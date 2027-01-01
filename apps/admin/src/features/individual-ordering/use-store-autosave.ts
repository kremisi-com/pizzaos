"use client";

import type { IndividualStore, InventoryMutation } from "@pizzaos/domain";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useAutosaveController, type Reconciliation } from "../autosave";
import { useAdminToast } from "../notifications";
import { sameStoreValue } from "./store-comparison";
import { classifyStoreFailure, rebaseSavedStore, withIngredientFood } from "./store-draft";
import { hasIncompleteCalendar } from "./service-calendar";

export type StoreConfigurationSection = "inventory" | "profile";

interface ConfigurationDraft { store: IndividualStore; confirmation?: string; confirmedSubdomain?: string; }
interface ConfigurationChange { draft: IndividualStore; original: IndividualStore; confirmation?: string; recordedConfirmation?: string; }

export interface StoreAutosaveOptions {
  store: IndividualStore;
  isNew: boolean;
  section: StoreConfigurationSection;
  onReconcile?: (draft: IndividualStore, original: IndividualStore) => Promise<Reconciliation<IndividualStore>>;
  onSaved?: () => void;
  onSave: (draft: IndividualStore, original: IndividualStore, addressConfirmation?: string, reviewed?: InventoryMutation) => Promise<IndividualStore | boolean | void>;
}

/** Preserve the acknowledged revisions while newer edits are queued in the same form. */
export function useStoreAutosave(
  { store, section, isNew, onSave, onSaved, onReconcile }: StoreAutosaveOptions,
  form: RefObject<HTMLFormElement | null>,
  addressConfirmation?: string
) {
  const automatic = !isNew;
  const draftRef = useRef(store);
  const notify = useAdminToast();
  const pendingSuccess = useRef(false);
  const [initial] = useState<ConfigurationDraft>(() => ({ store }));
  const { controller, snapshot } = useAutosaveController<ConfigurationDraft, ConfigurationChange>(initial, {
    same: (left, right) => left.confirmedSubdomain === right.confirmedSubdomain && left.confirmation === right.confirmation && sameStoreValue(
      isNew || section === "inventory" ? withIngredientFood(left.store) : left.store,
      isNew || section === "inventory" ? withIngredientFood(right.store) : right.store
    ),
    canSave: () => automatic && draftRef.current.ingredients.every(ingredient => ingredient.name.trim().length > 0) && form.current?.checkValidity() === true,
    classify: classifyStoreFailure,
    changes: (baseline, queued) => {
      const confirmation = queued.confirmation !== baseline.confirmation ? queued.confirmation : undefined;
      const confirmedSubdomain = baseline.store.orderingSubdomain ? undefined : queued.confirmedSubdomain;
      if (sameStoreValue(section === "inventory" ? withIngredientFood(baseline.store) : baseline.store, section === "inventory" ? withIngredientFood(queued.store) : queued.store) && !confirmation && !confirmedSubdomain) return null;
      const draft = { ...queued.store, configurationRevision: baseline.store.configurationRevision,
        ...(confirmedSubdomain ? { orderingSubdomain: confirmedSubdomain } : {}),
        ...(queued.store.orderSchedule && baseline.store.orderSchedule ? {
          orderSchedule: { ...queued.store.orderSchedule, revision: baseline.store.orderSchedule.revision }
        } : {}) };
      return { draft, original: baseline.store, confirmation, recordedConfirmation: queued.confirmation };
    },
    save: async change => {
      const result = await onSave(change.draft, change.original, change.confirmation);
      if (result === false) return false;
      pendingSuccess.current = true;
      const saved = typeof result === "object" && result ? result : change.draft;
      return { store: saved, confirmation: change.recordedConfirmation };
    },
    rebase: (local, submitted, saved) => ({
      store: rebaseSavedStore(local.store, submitted.store, saved.store),
      confirmation: local.confirmation === submitted.confirmation ? saved.confirmation : local.confirmation,
      confirmedSubdomain: saved.store.orderingSubdomain ? undefined : local.confirmedSubdomain
    }),
    ...(onReconcile ? { reconcile: async (baseline: ConfigurationDraft, submitted: ConfigurationDraft, change: ConfigurationChange) => {
      const result = await onReconcile(change.draft, baseline.store);
      if (result.kind === "confirmed") pendingSuccess.current = true;
      return result.kind === "confirmed" ? { kind: "confirmed" as const, value: {
        store: result.value,
        confirmation: submitted.confirmation
      } } : result;
    } } : {})
  });
  const draft = useMemo(() => isNew || section === "inventory" ? withIngredientFood(snapshot.draft.store) : snapshot.draft.store, [snapshot.draft.store, isNew, section]);
  const baseline = snapshot.baseline.store;
  const queued = snapshot.queued;
  const failed = ["failed", "conflict", "uncertain"].includes(snapshot.state);
  draftRef.current = draft;
  function setDraft(update: IndividualStore | ((current: IndividualStore) => IndividualStore)) {
    const current = controller.getSnapshot().draft;
    const next = typeof update === "function" ? update(current.store) : update;
    draftRef.current = next;
    controller.setDraft({ ...current, store: next });
  }
  function queueSave(next: IndividualStore, confirmation = addressConfirmation, confirmedSubdomain?: string) {
    const current = controller.getSnapshot();
    if (hasIncompleteCalendar(next.orderSchedule?.services)) return;
    const pendingSubdomain = ["pending", "saving"].includes(current.state) ? current.draft.confirmedSubdomain : undefined;
    controller.enqueue({ store: next, confirmation, confirmedSubdomain: confirmedSubdomain ?? pendingSubdomain });
  }
  useEffect(() => {
    if (failed) pendingSuccess.current = false;
    if (snapshot.error instanceof Error) notify(snapshot.error.message, "error");
  }, [snapshot.error, failed, notify]);
  useEffect(() => {
    if (pendingSuccess.current && snapshot.state === "idle" && !snapshot.hasUnsavedChanges) {
      pendingSuccess.current = false;
      onSaved?.();
    }
  }, [snapshot.state, snapshot.hasUnsavedChanges, onSaved]);

  return {
    controller, snapshot, draft, draftRef, baseline, queued, failed, setDraft, queueSave,
    discardPendingSuccess: () => { pendingSuccess.current = false; }
  };
}
