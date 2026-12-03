import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAutosaveController, type SaveAdapter, type Reconciliation } from '../features/autosave';

type Document = { stock: number; name: string };
type Command = { expected: Document; value: Document };
const initial: Document = { stock: 10, name: 'Farina' };
const document = (stock: number, name = 'Farina'): Document => ({ stock, name });
const same = (left: Document, right: Document) => left.stock === right.stock && left.name === right.name;
function deferred<T>() {
  let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function settle() { for (let index = 0; index < 12; index += 1) await Promise.resolve(); }
function fixture(overrides: Partial<SaveAdapter<Document, Command>> = {}) {
  const writes: ReturnType<typeof deferred<Document | false>>[] = [];
  const save = vi.fn<(command: Command) => Promise<Document | false>>(() => { const pending = deferred<Document | false>(); writes.push(pending); return pending.promise; });
  const adapter: SaveAdapter<Document, Command> = {
    same,
    changes: (baseline, draft) => same(baseline, draft) ? null : { expected: structuredClone(baseline), value: structuredClone(draft) },
    save,
    rebase: (local, submitted, confirmed) => ({ stock: local.stock === submitted.stock ? confirmed.stock : local.stock, name: local.name === submitted.name ? confirmed.name : local.name }),
    ...overrides,
  };
  const controller = createAutosaveController<Document, Command>(structuredClone(initial), adapter);
  return { controller, adapter, save, writes };
}
afterEach(() => { vi.useRealTimers(); });

describe('autosave controller public contract', () => {
  it('keeps an unblurred draft without writing and exposes unsaved protection', () => {
    const save = vi.fn(async (value: number) => value);
    const controller = createAutosaveController<number, number>(10, {
      same: (left, right) => left === right,
      changes: (baseline, draft) => baseline === draft ? null : draft,
      save,
      rebase: (local, submitted, confirmed) => local === submitted ? confirmed : local,
    });
    controller.setDraft(12);
    expect(controller.getSnapshot()).toMatchObject({ baseline: 10, draft: 12, hasUnsavedChanges: true });
    expect(save).not.toHaveBeenCalled();
  });
  it('keeps snapshots referentially stable until a transition and supports unsubscribe', () => {
    const f = fixture(); const snapshot = f.controller.getSnapshot(); const listener = vi.fn(); const unsubscribe = f.controller.subscribe(listener);
    expect(f.controller.getSnapshot()).toBe(snapshot); f.controller.setDraft(document(12)); expect(listener).toHaveBeenCalled(); const next = f.controller.getSnapshot(); expect(next).not.toBe(snapshot); expect(f.controller.getSnapshot()).toBe(next);
    unsubscribe(); const calls = listener.mock.calls.length; f.controller.setDraft(document(13)); expect(listener).toHaveBeenCalledTimes(calls);
  });
  it('serializes writes and coalesces queued edits against the confirmed baseline', async () => {
    const f = fixture(); f.controller.enqueue(document(12)); await settle(); expect(f.save).toHaveBeenCalledTimes(1);
    f.controller.enqueue(document(14)); f.controller.enqueue(document(15)); await settle(); expect(f.save).toHaveBeenCalledTimes(1);
    expect(f.controller.getSnapshot()).toMatchObject({ state: 'saving', draft: document(15), queued: true, hasUnsavedChanges: true });
    f.writes[0].resolve(document(12)); await settle(); expect(f.save).toHaveBeenCalledTimes(2); expect(f.save.mock.calls[1][0]).toEqual({ expected: document(12), value: document(15) });
    f.writes[1].resolve(document(15)); await settle(); expect(f.controller.getSnapshot()).toMatchObject({ state: 'idle', baseline: document(15), draft: document(15), queued: false, hasUnsavedChanges: false });
  });
  it('preserves later unblurred typing without implicitly sending it', async () => {
    const f = fixture(); f.controller.enqueue(document(12)); await settle(); f.controller.setDraft(document(15)); f.writes[0].resolve(document(12)); await settle();
    expect(f.controller.getSnapshot()).toMatchObject({ baseline: document(12), draft: document(15), hasUnsavedChanges: true }); expect(f.save).toHaveBeenCalledTimes(1);
    f.controller.enqueue(document(15)); await settle(); expect(f.save.mock.calls[1][0]).toEqual({ expected: document(12), value: document(15) });
  });
  it('keeps invalid queued work pending without polling and resumes on explicit enqueue', async () => {
    vi.useFakeTimers(); let valid = false; const canSave = vi.fn(() => valid); const f = fixture({ canSave });
    f.controller.enqueue(document(12)); await settle(); expect(f.controller.getSnapshot()).toMatchObject({ state: 'pending', queued: true, hasUnsavedChanges: true }); expect(f.save).not.toHaveBeenCalled();
    const checks = canSave.mock.calls.length; await vi.advanceTimersByTimeAsync(60_000); expect(canSave).toHaveBeenCalledTimes(checks); expect(vi.getTimerCount()).toBe(0);
    valid = true; f.controller.enqueue(document(12)); await settle(); expect(f.save).toHaveBeenCalledTimes(1);
  });
  it('does not send or report an error when changes returns null', async () => {
    const f = fixture(); f.controller.enqueue(structuredClone(initial)); await settle(); expect(f.save).not.toHaveBeenCalled(); expect(f.controller.getSnapshot()).toMatchObject({ state: 'idle', queued: false, hasUnsavedChanges: false });
  });
  it.each(['false', 'failed', 'conflict'] as const)('preserves drafts after %s and only retries explicitly', async kind => {
    const failure = new Error(kind); const f = fixture({ classify: () => kind === 'conflict' ? 'conflict' : 'failed' });
    f.controller.enqueue(document(12)); await settle(); f.controller.enqueue(document(15));
    if (kind === 'false') f.writes[0].resolve(false); else f.writes[0].reject(failure); await settle();
    expect(f.controller.getSnapshot()).toMatchObject({ state: kind === 'conflict' ? 'conflict' : 'failed', baseline: initial, draft: document(15), hasUnsavedChanges: true }); expect(f.save).toHaveBeenCalledTimes(1);
    await settle(); expect(f.save).toHaveBeenCalledTimes(1); f.controller.retry(); await settle(); expect(f.save).toHaveBeenCalledTimes(2); expect(f.save.mock.calls[1][0].expected).toEqual(initial);
  });
  it('uses failed as the default error classification', async () => {
    const f = fixture(); f.controller.enqueue(document(12)); await settle(); const error = new Error('known'); f.writes[0].reject(error); await settle(); expect(f.controller.getSnapshot()).toMatchObject({ state: 'failed', error, draft: document(12), baseline: initial });
  });
  it('enqueue after a known failure is an explicit new attempt', async () => {
    const f = fixture(); f.controller.enqueue(document(12)); await settle(); f.writes[0].resolve(false); await settle(); f.controller.enqueue(document(15)); await settle(); expect(f.save).toHaveBeenCalledTimes(2); expect(f.save.mock.calls[1][0]).toEqual({ expected: initial, value: document(15) });
  });
  it('stops queued writes if rebase rejects a changed remote field without partial updates', async () => {
    const conflict = new Error('revision_conflict'); const f = fixture({ rebase: () => { throw conflict; }, classify: () => 'conflict' });
    f.controller.enqueue(document(12)); await settle(); f.controller.enqueue(document(12, 'Farina 00')); f.writes[0].resolve(document(12, 'Integrale')); await settle();
    expect(f.controller.getSnapshot()).toMatchObject({ state: 'conflict', baseline: initial, draft: document(12, 'Farina 00'), hasUnsavedChanges: true }); expect(f.save).toHaveBeenCalledTimes(1);
  });
  it('adopts remote data only when clean and without queued or active work', async () => {
    const f = fixture(); expect(f.controller.receiveRemote(document(11))).toBe(true); expect(f.controller.getSnapshot()).toMatchObject({ baseline: document(11), draft: document(11) });
    f.controller.setDraft(document(12)); expect(f.controller.receiveRemote(document(99))).toBe(false); f.controller.enqueue(document(12)); await settle(); expect(f.controller.receiveRemote(document(99))).toBe(false);
    f.writes[0].resolve(false); await settle(); expect(f.controller.receiveRemote(document(99))).toBe(false); expect(f.controller.getSnapshot().draft).toEqual(document(12)); expect(f.save).toHaveBeenCalledTimes(1);
  });
  it('reset explicitly clears errors and queues once no request is active', async () => {
    const f = fixture(); f.controller.enqueue(document(12)); await settle(); f.writes[0].resolve(false); await settle(); f.controller.reset(document(30));
    expect(f.controller.getSnapshot()).toMatchObject({ state: 'idle', baseline: document(30), draft: document(30), queued: false, hasUnsavedChanges: false }); expect(f.controller.getSnapshot().error).toBeFalsy();
  });
  it('guards reset while a write is active', async () => {
    const f = fixture(); f.controller.enqueue(document(12)); await settle(); expect(() => f.controller.reset(document(30))).toThrow(); expect(f.controller.getSnapshot()).toMatchObject({ baseline: initial, draft: document(12), state: 'saving' });
  });
  it.each(['resolve', 'reject'] as const)('dispose ignores late %s and prevents queued writes and notifications', async outcome => {
    const f = fixture(); const listener = vi.fn(); f.controller.subscribe(listener); f.controller.enqueue(document(12)); await settle(); f.controller.enqueue(document(15)); f.controller.dispose(); const before = f.controller.getSnapshot(); const calls = listener.mock.calls.length;
    if (outcome === 'resolve') f.writes[0].resolve(document(12)); else f.writes[0].reject(new Error('late')); await settle();
    f.controller.setDraft(document(90)); f.controller.enqueue(document(91)); f.controller.retry(); f.controller.receiveRemote(document(92)); f.controller.reset(document(93)); await settle();
    expect(f.save).toHaveBeenCalledTimes(1); expect(listener).toHaveBeenCalledTimes(calls); expect(f.controller.getSnapshot()).toBe(before);
  });
  it('does not mutate objects previously supplied to adapter save when later edits arrive', async () => {
    const f = fixture(); const submitted = Object.freeze(document(12)); f.controller.enqueue(submitted); await settle(); const command = f.save.mock.calls[0][0]; const copy = structuredClone(command);
    Object.freeze(command.expected); Object.freeze(command.value); Object.freeze(command);
    f.controller.setDraft(document(15)); f.controller.enqueue(document(16)); f.writes[0].resolve(document(12)); await settle(); expect(command).toEqual(copy); expect(submitted).toEqual(document(12)); expect(initial).toEqual(document(10));
  });
});

describe('autosave uncertain write reconciliation', () => {
  async function uncertain(reconcile?: SaveAdapter<Document, Command>['reconcile']) {
    const f = fixture({ classify: () => 'uncertain', ...(reconcile ? { reconcile } : {}) });
    f.controller.enqueue(document(12)); await settle(); f.writes[0].reject(new Error('response lost')); await settle();
    expect(f.controller.getSnapshot()).toMatchObject({ state: 'uncertain', baseline: initial, draft: document(12), hasUnsavedChanges: true }); return f;
  }
  it('reads and confirms the previous commit without duplicating a write', async () => {
    const read = deferred<Reconciliation<Document>>(); const reconcile = vi.fn(() => read.promise); const f = await uncertain(reconcile);
    f.controller.retry(); await settle(); expect(reconcile).toHaveBeenCalledWith(initial, document(12), { expected: initial, value: document(12) }); expect(f.save).toHaveBeenCalledTimes(1);
    read.resolve({ kind: 'confirmed', value: document(12) }); await settle(); expect(f.save).toHaveBeenCalledTimes(1); expect(f.controller.getSnapshot()).toMatchObject({ state: 'idle', baseline: document(12), draft: document(12), hasUnsavedChanges: false });
  });
  it('retries an unapplied write using the identical original precondition', async () => {
    const reconcile = vi.fn(async (): Promise<Reconciliation<Document>> => ({ kind: 'unapplied' })); const f = await uncertain(reconcile); const first = structuredClone(f.save.mock.calls[0][0]);
    f.controller.retry(); await settle(); expect(reconcile).toHaveBeenCalledTimes(1); expect(f.save).toHaveBeenCalledTimes(2); expect(f.save.mock.calls[1][0]).toEqual(first);
  });
  it('stops on incompatible remote data and preserves the local draft', async () => {
    const reconcile = vi.fn(async (): Promise<Reconciliation<Document>> => ({ kind: 'conflict', error: new Error('changed elsewhere') })); const f = await uncertain(reconcile); f.controller.retry(); await settle();
    expect(f.controller.getSnapshot()).toMatchObject({ state: 'conflict', baseline: initial, draft: document(12), hasUnsavedChanges: true }); expect(f.save).toHaveBeenCalledTimes(1);
  });
  it('new edits cannot bypass reconciliation of an uncertain previous mutation', async () => {
    const read = deferred<Reconciliation<Document>>(); const reconcile = vi.fn(() => read.promise); const f = await uncertain(reconcile);
    f.controller.enqueue(document(15)); await settle(); expect(reconcile).toHaveBeenCalledWith(initial, document(12), { expected: initial, value: document(12) }); expect(f.save).toHaveBeenCalledTimes(1); expect(f.controller.getSnapshot().draft).toEqual(document(15));
    read.resolve({ kind: 'confirmed', value: document(12) }); await settle(); expect(f.save).toHaveBeenCalledTimes(2); expect(f.save.mock.calls[1][0]).toEqual({ expected: document(12), value: document(15) });
  });
  it.each(['absent', 'failed'] as const)('keeps uncertainty when reconciliation is %s', async mode => {
    const reconcile = mode === 'absent' ? undefined : vi.fn(async (): Promise<Reconciliation<Document>> => { throw new Error('offline'); }); const f = await uncertain(reconcile);
    f.controller.retry(); await settle(); expect(f.controller.getSnapshot()).toMatchObject({ state: 'uncertain', baseline: initial, draft: document(12), hasUnsavedChanges: true }); expect(f.save).toHaveBeenCalledTimes(1); expect(f.controller.receiveRemote(document(99))).toBe(false);
  });
  it('dispose ignores late reconciliation and never sends its queued edit', async () => {
    const read = deferred<Reconciliation<Document>>(); const f = await uncertain(() => read.promise); const listener = vi.fn(); f.controller.subscribe(listener); f.controller.enqueue(document(15)); await settle(); f.controller.dispose(); const count = listener.mock.calls.length;
    read.resolve({ kind: 'confirmed', value: document(12) }); await settle(); expect(listener).toHaveBeenCalledTimes(count); expect(f.save).toHaveBeenCalledTimes(1);
  });
});

