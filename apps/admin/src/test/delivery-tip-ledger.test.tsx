import { act } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AdminTip, TipLedger, TipLedgerApi } from "@pizzaos/domain";
import { afterEach, expect, it, vi } from "vitest";
import { TipLedgerPanel } from "../features/delivery";
import { PilotOperationalPanels } from "../composition/pilot-operational-panels";
import * as deliveryPorts from "../composition/api/rider-delivery-api";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const tip: AdminTip = { id: "tip", orderId: "order", recipient: "both", riderId: "rider", riderName: "Rider Uno",
  paidAt: "2026-12-07T10:00:00Z", amountCents: 301, riderCents: 151, storeCents: 150,
  status: "paid", adjustment: null, settlement: null, revision: 3 };

it("verifica la liquidazione dopo una risposta persa e mostra il risultato registrato", async () => {
  const settlement = { at: "2026-12-07T11:00:00Z", by: "operator" };
  const api: TipLedgerApi = {
    list: vi.fn(async () => ({ enabled: true, tips: [tip], nextCursor: null, riders: [{ id: "rider", name: "Rider Uno" }] })),
    read: vi.fn(async () => ({ ...tip, revision: 4, settlement })),
    settle: vi.fn(async () => { throw new Error("Risposta persa"); }),
  };
  render(<TipLedgerPanel api={api} storeId="roma" timeZone="Europe/Rome" />);
  const row = await screen.findByText("Ordine order", { exact: false });
  const entry = within(row.closest("li")!);
  fireEvent.click(entry.getByRole("button", { name: "Registra liquidazione" }));
  expect(entry.getByText(/1,51.*al rider/)).toBeTruthy();
  fireEvent.click(entry.getByRole("button", { name: "Conferma liquidazione" }));
  expect(await screen.findByText("Liquidazione registrata.")).toBeTruthy();
  expect(api.settle).toHaveBeenCalledWith("roma", "tip", 3);
  expect(api.settle).toHaveBeenCalledTimes(1);
  expect(api.read).toHaveBeenCalledWith("roma", "tip");
  expect(api.read).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(entry.queryByRole("button", { name: "Registra liquidazione" })).toBeNull();
});


function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

const ledger = (orderId: string): TipLedger => ({
  enabled: true, tips: [{ ...tip, orderId }], nextCursor: null, riders: [{ id: "rider", name: "Rider Uno" }],
});
const panel = (storeId: string) => <PilotOperationalPanels tab="delivery" storeId={storeId} store={null} orders={null} refreshVersion={0} onChanged={() => {}} />;

it("lo switch sede nel consumer scarta una lettura tardiva del registro precedente", async () => {
  const original = deferred<TipLedger>();
  const api: TipLedgerApi = {
    list: vi.fn(async storeId => storeId === "roma" ? original.promise : ledger("ordine-milano")),
    read: vi.fn(async () => tip), settle: vi.fn(async () => tip),
  };
  vi.spyOn(deliveryPorts, "createTipLedgerApi").mockReturnValue(api);
  const view = render(panel("roma"));
  expect(api.list).toHaveBeenCalledWith("roma", expect.any(Object));
  view.rerender(panel("milano"));
  expect(await screen.findByText("Ordine ordine-milano", { exact: false })).toBeTruthy();
  await act(async () => original.resolve(ledger("ordine-roma")));
  expect(screen.queryByText("Ordine ordine-roma", { exact: false })).toBeNull();
  expect(screen.getByText("Ordine ordine-milano", { exact: false })).toBeTruthy();
  expect(api.settle).not.toHaveBeenCalled();
});

it("una liquidazione con risposta persa dopo lo switch non rilegge né modifica la nuova sede", async () => {
  const original = deferred<AdminTip>();
  const api: TipLedgerApi = {
    list: vi.fn(async storeId => ledger(`ordine-${storeId}`)),
    read: vi.fn(async () => tip), settle: vi.fn(() => original.promise),
  };
  vi.spyOn(deliveryPorts, "createTipLedgerApi").mockReturnValue(api);
  const view = render(panel("roma"));
  await screen.findByText("Ordine ordine-roma", { exact: false });
  fireEvent.click(screen.getByRole("button", { name: "Registra liquidazione" }));
  fireEvent.click(screen.getByRole("button", { name: "Conferma liquidazione" }));
  view.rerender(panel("milano"));
  await screen.findByText("Ordine ordine-milano", { exact: false });
  await act(async () => original.reject(new Error("Risposta persa dopo il commit")));
  expect(api.settle).toHaveBeenCalledTimes(1);
  expect(api.settle).toHaveBeenCalledWith("roma", "tip", 3);
  expect(api.read).not.toHaveBeenCalled();
  expect(screen.queryByText("Liquidazione registrata.")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole("button", { name: "Registra liquidazione" })).toHaveProperty("disabled", false);
});
