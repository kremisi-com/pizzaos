import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAutosaveController, type SaveAdapter } from '../features/autosave';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
const same = (left: number, right: number) => left === right;
const changes = (baseline: number, draft: number) => same(baseline, draft) ? null : draft;
const rebase = (local: number, submitted: number, confirmed: number) => local === submitted ? confirmed : local;
function Probe({ save }: { save: SaveAdapter<number, number>['save'] }) {
  const { controller, snapshot } = useAutosaveController<number, number>(10, { same, changes, rebase, save });
  return <>
    <output aria-label="Bozza">{snapshot.draft}</output>
    <output aria-label="Stato">{snapshot.state}</output>
    <button onClick={() => controller.enqueue(12)}>Invia 12</button>
    <button onClick={() => controller.enqueue(15)}>Invia 15</button>
    <button onClick={() => controller.setDraft(18)}>Digita 18</button>
  </>;
}
async function settle() { await act(async () => { for (let index = 0; index < 12; index += 1) await Promise.resolve(); }); }
afterEach(cleanup);

describe('React autosave public hook', () => {
  it('survives StrictMode effect replay and keeps typing after the response', async () => {
    const pending = deferred<number>(); const save = vi.fn(() => pending.promise);
    render(<StrictMode><Probe save={save} /></StrictMode>); await settle(); fireEvent.click(screen.getByText('Invia 12')); await settle();
    expect(save).toHaveBeenCalledTimes(1); fireEvent.click(screen.getByText('Digita 18')); expect(screen.getByLabelText('Bozza').textContent).toBe('18');
    await act(async () => { pending.resolve(12); }); expect(screen.getByLabelText('Bozza').textContent).toBe('18'); expect(save).toHaveBeenCalledTimes(1);
  });
  it('does not dispatch queued writes after unmount and a late success', async () => {
    const pending = deferred<number>(); const save = vi.fn(() => pending.promise); const view = render(<StrictMode><Probe save={save} /></StrictMode>);
    await settle(); fireEvent.click(screen.getByText('Invia 12')); await settle(); fireEvent.click(screen.getByText('Invia 15')); await settle(); expect(save).toHaveBeenCalledTimes(1);
    view.unmount(); await settle(); await act(async () => { pending.resolve(12); }); await settle(); expect(save).toHaveBeenCalledTimes(1);
  });
  it('uses the current adapter callback after a React rerender', async () => {
    const oldSave = vi.fn(async (value: number) => value); const newSave = vi.fn(async (value: number) => value);
    const view = render(<Probe save={oldSave} />); view.rerender(<Probe save={newSave} />); fireEvent.click(screen.getByText('Invia 12')); await settle();
    expect(oldSave).not.toHaveBeenCalled(); expect(newSave).toHaveBeenCalledWith(12); expect(screen.getByLabelText('Bozza').textContent).toBe('12'); expect(screen.getByLabelText('Stato').textContent).toBe('idle');
  });
});

