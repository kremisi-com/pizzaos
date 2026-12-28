import { defaultPowerPlan, type PowerChange, type PowerState } from "@pizzaos/domain";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PcPowerPanel } from "../features/restaurant-onboarding/pc-power";

beforeEach(() => { vi.spyOn(document, "hasFocus").mockReturnValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const initial: PowerState = { plan: defaultPowerPlan, revision: 1, now: "2026-12-28T22:00:00Z",
  hold: false, night: "2026-12-29", busy: false, contact: null };
const input = () => screen.getByLabelText(/Inattività/) as HTMLInputElement;
const save = () => screen.getByRole("button", { name: "Salva" }) as HTMLButtonElement;

it("annulla da remoto anche senza desktop e distingue la conferma dal contatto", async () => {
  let state = initial;
  const control = vi.fn(async (_: AbortSignal, change?: PowerChange) => {
    if (change && "night" in change) {
      state = { ...state, revision: 2, hold: true };
      throw Error("offline");
    }
    return state;
  });
  render(<PcPowerPanel control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByText("Mantieni acceso stanotte"));
  await screen.findByText("Ripristina programma");
  screen.getByText("Contatto non verificato");
  expect(control.mock.calls.filter(call => call[1]).map(call => call[1])).toEqual([
    { night: initial.night, expected: false, hold: true }
  ]);
});

it("mantiene la bozza, non invia orari indipendenti e riconcilia la risposta persa", async () => {
  let state = initial;
  const control = vi.fn(async (_: AbortSignal, change?: PowerChange) => {
    if (change && "patch" in change) {
      state = { ...state, plan: { ...state.plan, ...change.patch }, revision: 3 };
      throw Error("offline");
    }
    return state;
  });
  render(<PcPowerPanel control={control} onDenied={vi.fn()} />);
  await screen.findByText("PC Andrea");
  fireEvent.change(input(), { target: { value: "35" } });
  state = { ...state, revision: 2, plan: { ...state.plan, wake: "09:00" } };
  fireEvent.focus(window);
  await screen.findByDisplayValue("09:00");
  fireEvent.click(save());
  await screen.findByText("Salvataggio confermato.");
  expect(save().disabled).toBe(true);
  expect(control.mock.calls.filter(call => call[1]).map(call => call[1])).toEqual([
    { expected: initial.plan, patch: { idle: 35 } }
  ]);
  expect(input().value).toBe("35");
});

it("nasconde i dati fino alla nuova verifica e conserva i soli vincoli modificati", async () => {
  const plan = { ...defaultPowerPlan, start: "07:00", wake: "04:00" };
  const control = vi.fn().mockResolvedValueOnce(initial).mockRejectedValueOnce(Error("offline"))
    .mockResolvedValue({ ...initial, plan });
  render(<PcPowerPanel control={control} onDenied={vi.fn()} />);
  await screen.findByText("PC Andrea");
  fireEvent.change(input(), { target: { value: "35" } });
  fireEvent.blur(window);
  expect(screen.queryByText("PC Andrea")).toBeNull();
  fireEvent.focus(window);
  await screen.findByRole("alert");
  expect(screen.queryByText("PC Andrea")).toBeNull();
  fireEvent.click(screen.getByText("Riprova"));
  await screen.findByDisplayValue("07:00");
  fireEvent.change(screen.getByLabelText("Inizio controlli"), { target: { value: "06:00" } });
  fireEvent.click(save());
  await screen.findByText(/Modifica non confermata/);
  expect(control.mock.calls.at(-1)?.[1]).toEqual({ expected: plan, patch: { idle: 35, start: "06:00" } });
});

it("rifiuta il rebase dello stesso campo e ignora la lettura superata", async () => {
  let resolve!: (state: PowerState) => void;
  const late = new Promise<PowerState>(done => { resolve = done; });
  const control = vi.fn().mockResolvedValueOnce(initial).mockReturnValueOnce(late)
    .mockResolvedValue({ ...initial, revision: 2, plan: { ...initial.plan, idle: 45 } });
  const view = render(<PcPowerPanel control={control} onDenied={vi.fn()} />);
  await screen.findByText("PC Andrea");
  fireEvent.change(input(), { target: { value: "35" } });
  fireEvent.focus(window);
  fireEvent.focus(window);
  await screen.findByRole("alert");
  resolve(initial);
  await waitFor(() => expect(input().value).toBe("35"));
  expect(save().disabled).toBe(true);
  fireEvent.click(screen.getByText("Ricarica i valori salvati"));
  expect(input().value).toBe("45");
  view.unmount();
  expect(control.mock.calls[2][0].aborted).toBe(true);
});
