import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AdminTip, TipLedgerApi } from "@pizzaos/domain";
import { afterEach, expect, it, vi } from "vitest";
import { TipLedgerPanel } from "../features/delivery";

afterEach(cleanup);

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
