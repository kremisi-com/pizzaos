import type { SentryChange, SentryState } from "@pizzaos/domain";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SentryPanel } from "../features/restaurant-onboarding/sentry";

beforeEach(() => { vi.spyOn(document, "hasFocus").mockReturnValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const initial: SentryState = { mode: "automatic", revision: 1, history: [] };

it("riconcilia la risposta persa senza ripetere il cambio", async () => {
  let state = initial;
  const control = vi.fn(async (_signal: AbortSignal, change?: SentryChange) => {
    if (change && "mode" in change) {
      state = { ...state, revision: 2, mode: change.mode };
      throw Error("offline");
    }
    return state;
  });
  render(<SentryPanel control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByText("Monitoraggio"));
  await waitFor(() => expect(screen.getByText("Monitoraggio").getAttribute("aria-pressed")).toBe("true"));
  expect(control.mock.calls.filter(call => call[1])).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("ignora letture tardive e cancella i dati al cambio di sessione", async () => {
  let resolve!: (state: SentryState) => void;
  const late = new Promise<SentryState>(done => { resolve = done; });
  const control = vi.fn().mockReturnValueOnce(late).mockResolvedValueOnce({ ...initial, mode: "monitor" });
  const view = render(<SentryPanel control={control} onDenied={vi.fn()} />);
  fireEvent.blur(window);
  fireEvent.focus(window);
  await screen.findByText("Monitoraggio");
  resolve(initial);
  await waitFor(() => expect(screen.getByText("Monitoraggio").getAttribute("aria-pressed")).toBe("true"));
  view.unmount();
  expect(control.mock.calls[1][0].aborted).toBe(true);
});

it("conferma solo la PR e la revisione mostrate", async () => {
  const head = "b".repeat(40);
  const state: SentryState = { mode: "assisted", revision: 2, history: [
    { revision: 3, at: "2026-12-20T23:23:00Z", value: { policy: 2, issue: "PIZZAOS-BACKEND-1P",
      severity: "error", eventsInTwoHours: null, observedAt: null, diagnosis: "Causa confermata",
      stage: "PR", prs: [1], head, tests: "Superati", ci: "Superati", run: null, release: null,
      pathSucceeded: null, clean30m: null, blocks: [] } }
  ] };
  const control = vi.fn().mockResolvedValue(state);
  render(<SentryPanel control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByText("Approva merge e rilascio"));
  await waitFor(() => expect(control).toHaveBeenLastCalledWith(expect.anything(),
    { expected: 2, observationRevision: 3, approved: { pr: 1, head } }));
});
