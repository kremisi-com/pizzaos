export type SaveState = "idle" | "pending" | "saving" | "failed" | "conflict" | "uncertain";
export type SaveFailure = "failed" | "conflict" | "uncertain";

export type Reconciliation<T> =
  | { kind: "confirmed"; value: T }
  | { kind: "unapplied" }
  | { kind: "conflict"; error?: unknown };

export interface SaveAdapter<T, C> {
  same(left: T, right: T): boolean;
  changes(baseline: T, draft: T): C | null;
  save(changes: C): Promise<T | false>;
  rebase(local: T, submitted: T, confirmed: T): T;
  canSave?(): boolean;
  classify?(error: unknown): SaveFailure;
  reconcile?(baseline: T, submitted: T, changes: C): Promise<Reconciliation<T>>;
}

export interface AutosaveSnapshot<T> {
  readonly draft: T;
  readonly baseline: T;
  readonly state: SaveState;
  readonly error: unknown;
  readonly queued: boolean;
  readonly hasUnsavedChanges: boolean;
}

export interface AutosaveController<T> {
  getSnapshot(): AutosaveSnapshot<T>;
  subscribe(listener: () => void): () => void;
  setDraft(draft: T): void;
  enqueue(draft: T): void;
  retry(): void;
  receiveRemote(value: T): boolean;
  reset(value: T): void;
  dispose(): void;
}
