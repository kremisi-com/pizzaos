import type { AutosaveController, AutosaveSnapshot, SaveAdapter, SaveFailure, SaveState } from "./types";

interface Submission<T, C> { baseline: T; draft: T; changes: C; }

/** Serializes intentional saves; data semantics and recovery evidence belong to the adapter. */
export function createAutosaveController<T, C>(initial: T, adapter: SaveAdapter<T, C>): AutosaveController<T> {
  let baseline = initial;
  let draft = initial;
  let state: SaveState = "idle";
  let error: unknown;
  let queued: { draft: T } | undefined;
  let uncertain: Submission<T, C> | undefined;
  let working = false;
  let disposed = false;
  const listeners = new Set<() => void>();
  let snapshot: AutosaveSnapshot<T> = {
    baseline, draft, state, error, queued: false, hasUnsavedChanges: false
  };

  function publish() {
    if (disposed) return;
    snapshot = {
      baseline, draft, state, error, queued: queued !== undefined,
      hasUnsavedChanges: working || queued !== undefined || state === "failed" || state === "conflict" || state === "uncertain" || !adapter.same(baseline, draft)
    };
    for (const listener of [...listeners]) {
      if (disposed) break;
      listener();
    }
  }

  function stop(failure: SaveFailure, reason: unknown) {
    state = failure;
    error = reason;
  }

  function adopt(submission: Submission<T, C>, confirmed: T): boolean {
    // Both computations must finish before changing any canonical or queued state.
    try {
      const rebasedDraft = adapter.rebase(draft, submission.draft, confirmed);
      const rebasedQueue = queued ? { draft: adapter.rebase(queued.draft, submission.draft, confirmed) } : undefined;
      baseline = confirmed;
      draft = rebasedDraft;
      queued = rebasedQueue;
      error = undefined;
      return true;
    } catch (reason) {
      stop("conflict", reason);
      return false;
    }
  }

  async function drain() {
    if (working || disposed) return;
    working = true;
    try {
      if (uncertain) {
        const submission = uncertain;
        if (!adapter.reconcile) { stop("uncertain", error); return; }
        state = "saving";
        publish();
        if (disposed) return;
        try {
          const result = await adapter.reconcile(submission.baseline, submission.draft, submission.changes);
          if (disposed) return;
          if (result.kind === "conflict") {
            uncertain = undefined;
            stop("conflict", result.error);
            return;
          }
          if (result.kind === "confirmed" && !adopt(submission, result.value)) {
            uncertain = undefined;
            return;
          }
          uncertain = undefined;
          error = undefined;
        } catch (reason) {
          if (!disposed) stop("uncertain", reason);
          return;
        }
      }

      while (queued && !disposed) {
        if (adapter.canSave && !adapter.canSave()) {
          state = "pending";
          error = undefined;
          return;
        }
        const next = queued;
        let changes: C | null;
        try { changes = adapter.changes(baseline, next.draft); }
        catch (reason) { stop("conflict", reason); return; }
        if (changes === null) {
          queued = undefined;
          state = "idle";
          error = undefined;
          continue;
        }
        const submission: Submission<T, C> = { baseline, draft: next.draft, changes };
        queued = undefined;
        state = "saving";
        error = undefined;
        publish();
        if (disposed) return;
        try {
          const confirmed = await adapter.save(changes);
          if (disposed) return;
          if (confirmed === false) { stop("failed", undefined); return; }
          if (!adopt(submission, confirmed)) return;
          state = queued ? "pending" : "idle";
        } catch (reason) {
          if (disposed) return;
          const failure = adapter.classify?.(reason) ?? "failed";
          if (failure === "uncertain") uncertain = submission;
          stop(failure, reason);
          return;
        }
      }
      state = "idle";
    } finally {
      working = false;
      publish();
    }
  }

  function requestSave(value: T) {
    if (disposed) return;
    draft = value;
    queued = { draft: value };
    if (!working) {
      state = uncertain ? "uncertain" : "pending";
      error = uncertain ? error : undefined;
    }
    publish();
    void drain();
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      if (disposed) return () => undefined;
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setDraft(value) {
      if (disposed || Object.is(draft, value)) return;
      draft = value;
      publish();
    },
    enqueue: requestSave,
    retry() { requestSave(draft); },
    receiveRemote(value) {
      if (disposed || working || queued || state !== "idle" || !adapter.same(baseline, draft)) return false;
      baseline = value;
      draft = value;
      publish();
      return true;
    },
    reset(value) {
      if (disposed) return;
      if (working) throw new Error("Un salvataggio è ancora in corso.");
      baseline = value;
      draft = value;
      queued = undefined;
      uncertain = undefined;
      state = "idle";
      error = undefined;
      publish();
    },
    dispose() {
      disposed = true;
      queued = undefined;
      listeners.clear();
    }
  };
}
