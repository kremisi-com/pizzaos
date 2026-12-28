import type { ExecutionChange, ExecutionState } from "@pizzaos/domain";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ExecutionPanel } from "../features/restaurant-onboarding/execution";

beforeEach(() => { vi.spyOn(document, "hasFocus").mockReturnValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const initial: ExecutionState = { paused: false, policy: 0, today: 2, open: true, history: [], tasks: [] };

it("riconosce una pausa confermata dopo risposta persa, senza reinviarla", async () => {
  let state = initial;
  const control = vi.fn(async (_: AbortSignal, change?: ExecutionChange) => {
    if (change) {
      state = { ...state, policy: 1, paused: true, history: [{ revision: 1, operation: change.operation,
        value: { paused: true }, day: "2026-12-29", at: "2026-12-29T13:00:00Z" }] };
      throw Error("offline");
    }
    return state;
  });
  render(<ExecutionPanel control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByText("Pausa"));
  await screen.findByText("Riprendi");
  expect(control.mock.calls.filter(call => call[1])).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("non conferma una richiesta superata e rimuove i dati dopo revoca", async () => {
  let denied = false;
  const onDenied = vi.fn();
  const control = vi.fn(async (_: AbortSignal, change?: ExecutionChange) => {
    if (denied) throw { status: 403 };
    if (change) throw Error("conflict");
    return initial;
  });
  render(<ExecutionPanel control={control} onDenied={onDenied} />);
  fireEvent.click(await screen.findByText("Pausa"));
  await screen.findByRole("alert");
  denied = true;
  fireEvent.focus(window);
  await waitFor(() => expect(onDenied).toHaveBeenCalledOnce());
  expect(screen.queryByText("Pausa")).toBeNull();
});
