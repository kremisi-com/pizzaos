import type { StoreStripeAdminApi, StoreStripeStatus } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreStripePanel } from "../features/store-stripe";

const disabled = { enabled: false, readiness: "unlinked", revision: 0 } satisfies StoreStripeStatus;
const pending = { enabled: true, readiness: "pending", revision: 1 } satisfies StoreStripeStatus;

function fixture() {
  const unexpected = async (): Promise<never> => { throw new Error("Operazione inattesa."); };
  return {
    read: vi.fn<StoreStripeAdminApi["read"]>().mockResolvedValue(disabled),
    reconcile: vi.fn<StoreStripeAdminApi["reconcile"]>().mockImplementation(unexpected),
    setEnabled: vi.fn<StoreStripeAdminApi["setEnabled"]>().mockImplementation(unexpected),
    startOnboarding: vi.fn<StoreStripeAdminApi["startOnboarding"]>().mockImplementation(unexpected),
    adoptExisting: vi.fn<StoreStripeAdminApi["adoptExisting"]>().mockImplementation(unexpected)
  } satisfies StoreStripeAdminApi;
}

afterEach(cleanupDom);

describe("configurazione Stripe della sede", () => {
  it("riconcilia al ritorno da Stripe e non mostra il comando del team al gestore", async () => {
    const api = fixture();
    api.reconcile.mockResolvedValue(pending);
    renderDom(<StoreStripePanel api={api} storeId="a" canManage={false} onboardingReturn="return" />);
    await domScreen.findByText("Verifica in corso");
    expect(api.reconcile).toHaveBeenCalledWith("a");
    expect(api.startOnboarding).not.toHaveBeenCalled();
    expect(domScreen.queryByRole("button", { name: "Disabilita Stripe" })).toBeNull();
  });

  it("conferma l'abilitazione dopo una risposta persa solo rileggendo lo stato", async () => {
    const api = fixture();
    api.read.mockResolvedValueOnce(disabled).mockResolvedValue(pending);
    api.setEnabled.mockRejectedValue(new Error("Risposta persa."));
    renderDom(<StoreStripePanel api={api} storeId="a" canManage />);
    domFireEvent.click(await domScreen.findByRole("button", { name: "Abilita Stripe" }));
    await domScreen.findByText("Verifica in corso");
    expect(api.setEnabled).toHaveBeenCalledWith("a", { enabled: true, expectedRevision: 0 });
    expect(api.read).toHaveBeenCalledTimes(2);
    expect(domScreen.queryByRole("alert")).toBeNull();
  });

  it("ignora una modifica che si conclude dopo il passaggio a un'altra sede", async () => {
    const api = fixture();
    let finish!: (status: StoreStripeStatus) => void;
    api.setEnabled.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const ui = renderDom(<StoreStripePanel key="a" api={api} storeId="a" canManage />);
    domFireEvent.click(await domScreen.findByRole("button", { name: "Abilita Stripe" }));
    ui.rerender(<StoreStripePanel key="b" api={api} storeId="b" canManage />);
    await domScreen.findByText("Pagamenti Stripe disabilitati");
    finish(pending);
    await domWaitFor(() => {
      expect(domScreen.getByText("Pagamenti Stripe disabilitati")).toBeTruthy();
      expect(domScreen.queryByText("Verifica in corso")).toBeNull();
    });
  });
});
