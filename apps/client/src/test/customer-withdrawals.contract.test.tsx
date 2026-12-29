import { afterEach, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent as fire, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import type { CustomerWithdrawalApi, CustomerWithdrawals, WithdrawalReceipt } from "@pizzaos/domain";
import { WithdrawalAccess, ProfileWithdrawals } from "../features/customer-profile";

afterEach(() => cleanupDom());

const receipt: WithdrawalReceipt = {
  membershipId: "contract", storeId: "store-a", name: "Alice", transmittedAt: "2026-12-04T12:00:00Z", text: "Ricevuta per Alice"
};

function account(saved: WithdrawalReceipt | null = null): CustomerWithdrawals {
  return {
    actorId: "alice", name: "Alice", storeId: "store-a", storeName: "Sede A",
    contracts: [{ previous: false, periodStart: null, membershipId: "contract", planName: "Card", recurring: false, receipt: saved }]
  };
}

function panel(api: CustomerWithdrawalApi, refreshVersion = 0, storeId = "store-a") {
  return <ProfileWithdrawals key={storeId} api={api} storeId={storeId} actorId="alice" refreshVersion={refreshVersion} />;
}

it("rilegge dopo risposta persa, senza seconda dichiarazione o perdita della bozza se la lettura fallisce", async () => {
  const withdrawals = vi.fn<CustomerWithdrawalApi["withdrawals"]>()
    .mockResolvedValueOnce(account()).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(account(receipt));
  const withdraw = vi.fn<CustomerWithdrawalApi["withdraw"]>().mockRejectedValue(new Error());
  renderDom(panel({ withdrawals, withdraw }));
  fire.click(await screen.findByText("Recedere dal contratto qui"));
  const field = screen.getByLabelText("Nome e cognome");
  fire.change(field, { target: { value: "Alice B" } });
  const button = screen.getByText("Conferma recesso");
  fire.click(button);
  fire.click(button);
  const retry = await screen.findByText("Verifica recessi");
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect((field as HTMLInputElement).value).toBe("Alice B");
  fire.click(retry);
  expect(await screen.findByText("Ricevuta per Alice")).toBeTruthy();
  expect(screen.getByText(/un altro nome/)).toBeTruthy();
  expect(withdraw).toHaveBeenCalledTimes(1);
  expect(withdraw).toHaveBeenCalledWith("store-a", "contract", {
    name: "Alice B", expectedActorId: "alice", channel: "profile", confirm: true
  });
});

it.each(["other", "unauthorized", "forbidden"])("rimuove la ricevuta se cambia la sessione al focus: %s", async reason => {
  const withdrawals = vi.fn<CustomerWithdrawalApi["withdrawals"]>().mockResolvedValueOnce(account(receipt));
  if (reason === "other") withdrawals.mockResolvedValueOnce({ ...account(), actorId: "bob" });
  else withdrawals.mockRejectedValueOnce({ code: reason });
  const api = { withdrawals, withdraw: vi.fn() };
  const ui = renderDom(panel(api));
  await screen.findByText("Scarica ricevuta di recesso");
  ui.rerender(panel(api, 1));
  await screen.findByText("Verifica recessi");
  expect(screen.queryByText("Scarica ricevuta di recesso")).toBeNull();
  expect(screen.queryByText("Ricevuta per Alice")).toBeNull();
});

it("mantiene la bozza se il catalogo è nascosto e fallisce il refresh dell’elenco personale", async () => {
  const api = {
    withdrawalStores: vi.fn().mockResolvedValueOnce(["store-a"]).mockRejectedValueOnce(new Error()),
    withdrawals: async () => account(), withdraw: vi.fn()
  };
  const hidden = (version: number, recovered = false) => <WithdrawalAccess api={api} actorId="alice" selectedId={recovered ? "store-b" : ""}
    stores={recovered ? [{ id: "store-a" }, { id: "store-b" }] : []} refreshVersion={version} />;
  const ui = renderDom(hidden(0));
  fire.click(await screen.findByText("Recedere dal contratto qui"));
  fire.focus(screen.getByLabelText("Nome e cognome"));
  fire.change(screen.getByLabelText("Nome e cognome"), { target: { value: "Alice B" } });
  ui.rerender(hidden(1));
  await screen.findByText("Riprova a caricare gli altri contratti");
  ui.rerender(hidden(1, true));
  expect(screen.getByLabelText<HTMLInputElement>("Nome e cognome").value).toBe("Alice B");
});

it("ignora la lettura superata e la conferma tardiva dopo il cambio sede", async () => {
  let release!: (value: CustomerWithdrawals) => void;
  let finish!: (value: WithdrawalReceipt) => void;
  const api: CustomerWithdrawalApi = {
    withdrawals: vi.fn<CustomerWithdrawalApi["withdrawals"]>()
      .mockImplementationOnce(() => new Promise(resolve => { release = resolve; }))
      .mockResolvedValueOnce(account())
      .mockResolvedValueOnce({ ...account(), storeId: "store-b", contracts: [] }),
    withdraw: () => new Promise(resolve => { finish = resolve; })
  };
  const ui = renderDom(panel(api));
  ui.rerender(panel(api, 1));
  fire.click(await screen.findByText("Recedere dal contratto qui"));
  release(account(receipt));
  fire.click(screen.getByText("Conferma recesso"));
  ui.rerender(panel(api, 1, "store-b"));
  finish(receipt);
  await waitFor(() => expect(api.withdrawals).toHaveBeenCalledTimes(3));
  expect(screen.queryByText("Ricevuta per Alice")).toBeNull();
  expect(screen.queryByText("Conferma recesso")).toBeNull();
});
