import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { DeliveryDispatchOptions } from "@pizzaos/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DeliveryDispatchDialog } from "../features/orders/components/delivery-dispatch-dialog";

const dialogMethods = Object.getOwnPropertyDescriptors(HTMLDialogElement.prototype);
beforeAll(() => Object.defineProperties(HTMLDialogElement.prototype, {
  showModal: { configurable: true, value(this: HTMLDialogElement) { this.setAttribute("open", ""); } },
  close: { configurable: true, value(this: HTMLDialogElement) { this.removeAttribute("open"); } },
}));
afterEach(cleanup);
afterAll(() => {
  for (const name of ["showModal", "close"]) {
    if (dialogMethods[name]) Object.defineProperty(HTMLDialogElement.prototype, name, dialogMethods[name]);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
});

const mario = { id: "mario", name: "Mario" };
const luisa = { id: "luisa", name: "Luisa" };
const assignment = { riderId: mario.id, assignedAt: "2026-12-07T16:30:00.000Z" };
const ready: DeliveryDispatchOptions = { status: "ready", riders: [mario, luisa], suggestedRiderId: null, assignment: null };
const confirm = () => screen.getByRole("button", { name: "Avvia consegna" }) as HTMLButtonElement;
const radio = (name: string) => screen.getByRole("radio", { name }) as HTMLInputElement;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

describe("conferma della partenza", () => {
  it.each([{ riders: [] }, { riders: [mario, luisa] }])("richiede una scelta esplicita con $riders e nessun suggerimento", async ({ riders }) => {
    const api = { dispatchOptions: vi.fn().mockResolvedValueOnce({ ...ready, riders })
      .mockResolvedValue({ ...ready, riders, status: "out_for_delivery" }) };
    const onDispatch = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<DeliveryDispatchDialog api={api} orderId="ordine" refreshVersion={0} busy={false} onDispatch={onDispatch} onClose={onClose} />);

    await screen.findByRole("radio", { name: "Senza rider" });
    expect(radio("Senza rider").checked).toBe(false);
    expect(confirm().disabled).toBe(true);
    fireEvent.click(radio("Senza rider"));
    fireEvent.click(confirm());
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onDispatch).toHaveBeenCalledOnce();
    expect(onDispatch).toHaveBeenCalledWith("ordine", { action: "dispatch", riderId: null, expectedAssignment: null });
  });

  it("scarta una rilettura tardiva e conserva la scelta senza rider durante un cambio di assegnazione", async () => {
    const late = deferred<DeliveryDispatchOptions>();
    const api = { dispatchOptions: vi.fn().mockResolvedValueOnce({ ...ready, suggestedRiderId: mario.id })
      .mockReturnValueOnce(late.promise)
      .mockResolvedValueOnce({ ...ready, assignment, suggestedRiderId: mario.id })
      .mockResolvedValue({ ...ready, status: "out_for_delivery", assignment: null }) };
    const onDispatch = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    const props = { api, orderId: "ordine", busy: false, onDispatch, onClose };
    const view = render(<DeliveryDispatchDialog {...props} refreshVersion={0} />);

    await screen.findByRole("radio", { name: "Senza rider" });
    expect(screen.queryByRole("radio", { name: "Mario" })).toBeNull();
    expect(confirm().disabled).toBe(true);
    fireEvent.click(radio("Senza rider"));
    view.rerender(<DeliveryDispatchDialog {...props} refreshVersion={1} />);
    expect(confirm().disabled).toBe(true);
    view.rerender(<DeliveryDispatchDialog {...props} refreshVersion={2} />);
    await screen.findByText(/L’assegnazione del rider è cambiata/);
    expect(screen.getByText("Rider assegnato: Mario")).toBeTruthy();
    await act(async () => late.resolve({ ...ready, riders: [mario], suggestedRiderId: mario.id }));
    expect(radio("Senza rider").checked).toBe(true);
    expect(onDispatch).not.toHaveBeenCalled();
    fireEvent.click(confirm());
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(onDispatch).toHaveBeenCalledOnce();
    expect(onDispatch).toHaveBeenCalledWith("ordine", { action: "dispatch", riderId: null, expectedAssignment: assignment });
  });

  it("rilegge prima di riprovare un esito incerto e ignora la risposta dopo il cambio di ordine", async () => {
    const pending = deferred<DeliveryDispatchOptions>();
    const api = { dispatchOptions: vi.fn()
      .mockResolvedValueOnce({ ...ready, riders: [mario], suggestedRiderId: mario.id })
      .mockRejectedValueOnce(new Error("network"))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue({ ...ready, riders: [luisa], suggestedRiderId: luisa.id }) };
    const onDispatch = vi.fn().mockRejectedValue(new Error("network"));
    const onClose = vi.fn();
    const props = { api, refreshVersion: 0, busy: false, onDispatch, onClose };
    const view = render(<DeliveryDispatchDialog {...props} key="primo" orderId="primo" />);

    fireEvent.click(await screen.findByRole("radio", { name: "Senza rider" }));
    fireEvent.click(confirm());
    fireEvent.click(await screen.findByRole("button", { name: "Aggiorna ordini" }));
    expect(onDispatch).toHaveBeenCalledOnce();
    view.rerender(<DeliveryDispatchDialog {...props} key="secondo" orderId="secondo" />);
    await screen.findByRole("radio", { name: "Senza rider" });
    await act(async () => pending.resolve({ ...ready, status: "out_for_delivery", assignment }));
    expect(radio("Senza rider").checked).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
    expect(onDispatch).toHaveBeenCalledOnce();
  });
});
