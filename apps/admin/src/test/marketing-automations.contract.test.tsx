import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomerMarketingApi, CustomerMarketingAutomationConfiguration, PromotionCoupon } from "@pizzaos/domain";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { CustomerMarketingAutomationDeliveries, CustomerMarketingAutomationEditor } from "../features/customer-marketing";
import { UnsavedChangesProvider } from "../features/unsaved-changes";
import { createCustomerMarketingApi } from "../composition/api/customer-marketing-api";

const initial: CustomerMarketingAutomationConfiguration = {
  inactivityEnabled: false, inactivityDays: 30, inactivityCouponId: null, inactivityTitle: "", inactivityBody: "",
  inactivityValidityDays: 14, inactivitySendTime: "10:00", reviewCouponEnabled: false, reviewCouponId: null,
  reviewValidityDays: 14, reviewSendTime: "10:00", birthdaySendTime: "10:00"
};
const hidden: PromotionCoupon = { id: "hidden", code: "TORNA", active: true, public: false, kind: "percent", value: 1000, startsAt: null, endsAt: null, minimumCents: 1500, productIds: [], globalLimit: null, perCustomerLimit: null, revision: 1 };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
function fixture(value = initial) {
  let saved = { ...value };
  const api = {
    automation: vi.fn<CustomerMarketingApi["automation"]>(async () => ({ ...saved })),
    saveAutomation: vi.fn<CustomerMarketingApi["saveAutomation"]>(async (_store, input) => {
      for (const [key, change] of Object.entries(input)) if (change) saved = { ...saved, [key]: change.value };
      return { ...saved };
    })
  };
  return { api, onSaved: vi.fn(), setSaved: (next: CustomerMarketingAutomationConfiguration) => { saved = next; } };
}
const title = () => screen.getByLabelText<HTMLInputElement>("Titolo recupero inattività");
function editTitle(value: string) { fireEvent.change(title(), { target: { value } }); fireEvent.blur(title()); }
afterEach(() => { cleanupDom(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("automazioni marketing: contratto editor", () => {
  it("permette i coupon nascosti, esclude quelli personali e attiva soltanto una configurazione completa", async () => {
    const f = fixture();
    renderDom(<CustomerMarketingAutomationEditor api={f.api} storeId="store-a" initial={initial} coupons={[hidden, { ...hidden, id: "personal", code: "PERSONALE", customerIds: ["alice"] }]} products={[]} onSaved={f.onSaved} />);
    const coupon = screen.getByLabelText<HTMLSelectElement>("Coupon recupero inattività");
    expect([...coupon.options].map(option => option.value)).toEqual(["", "hidden"]);
    const toggle = screen.getByLabelText<HTMLInputElement>("Sconto automatico cliente inattivo attivo");
    expect(toggle.disabled).toBe(true);
    fireEvent.change(coupon, { target: { value: "hidden" } });
    await waitFor(() => expect(f.api.saveAutomation).toHaveBeenCalledWith("store-a", { inactivityCouponId: { expected: null, value: "hidden" } }));
    editTitle("Torna a trovarci");
    fireEvent.change(screen.getByLabelText("Messaggio recupero inattività"), { target: { value: "Un vantaggio per il tuo prossimo ordine." } });
    fireEvent.blur(screen.getByLabelText("Messaggio recupero inattività"));
    await waitFor(() => expect(toggle.disabled).toBe(false));
    fireEvent.click(toggle);
    await waitFor(() => expect(f.api.saveAutomation).toHaveBeenLastCalledWith("store-a", { inactivityEnabled: { expected: false, value: true } }));
    expect(screen.getAllByText(/10% di sconto/)).toHaveLength(1);
    expect(screen.getByText(/non richiede di lasciare una recensione/)).toBeTruthy();
  });

  it("salva soglia, orari distinti e durata con le sole precondizioni intenzionali", async () => {
    const f = fixture();
    renderDom(<CustomerMarketingAutomationEditor api={f.api} storeId="store-a" initial={initial} coupons={[]} products={[]} onSaved={f.onSaved} />);
    fireEvent.change(screen.getByLabelText("Giorni di inattività"), { target: { value: "60" } });
    await waitFor(() => expect(f.api.saveAutomation).toHaveBeenLastCalledWith("store-a", { inactivityDays: { expected: 30, value: 60 } }));
    fireEvent.change(screen.getByLabelText("Orario richiesta recensione"), { target: { value: "11:30" } });
    await waitFor(() => expect(f.api.saveAutomation).toHaveBeenLastCalledWith("store-a", { reviewSendTime: { expected: "10:00", value: "11:30" } }));
    const duration = screen.getByLabelText("Durata coupon dopo ordine (giorni)");
    fireEvent.change(duration, { target: { value: "21" } });
    expect(f.api.saveAutomation).toHaveBeenCalledTimes(2);
    fireEvent.blur(duration);
    await waitFor(() => expect(f.api.saveAutomation).toHaveBeenLastCalledWith("store-a", { reviewValidityDays: { expected: 14, value: 21 } }));
  });

  it("conserva un campo remoto indipendente nella risposta senza riscriverlo", async () => {
    const f = fixture();
    f.api.saveAutomation.mockResolvedValueOnce({ ...initial, inactivityTitle: "Nuovo titolo", birthdaySendTime: "12:00" });
    renderDom(<CustomerMarketingAutomationEditor api={f.api} storeId="store-a" initial={initial} coupons={[]} products={[]} onSaved={f.onSaved} />);
    editTitle("Nuovo titolo");
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("Orario messaggio compleanno").value).toBe("12:00"));
    expect(f.api.saveAutomation).toHaveBeenCalledTimes(1);
    expect(f.api.saveAutomation).toHaveBeenCalledWith("store-a", { inactivityTitle: { expected: "", value: "Nuovo titolo" } });
  });

  it("accoda lo stesso campo dopo una conferma compatibile", async () => {
    const f = fixture(); const gate = deferred<CustomerMarketingAutomationConfiguration>();
    f.api.saveAutomation.mockImplementationOnce(async () => gate.promise);
    renderDom(<CustomerMarketingAutomationEditor api={f.api} storeId="store-a" initial={initial} coupons={[]} products={[]} onSaved={f.onSaved} />);
    editTitle("Primo titolo"); await waitFor(() => expect(f.api.saveAutomation).toHaveBeenCalledTimes(1));
    editTitle("Titolo successivo"); gate.resolve({ ...initial, inactivityTitle: "Primo titolo" });
    await waitFor(() => expect(f.api.saveAutomation).toHaveBeenCalledTimes(2));
    expect(f.api.saveAutomation.mock.calls[1]).toEqual(["store-a", { inactivityTitle: { expected: "Primo titolo", value: "Titolo successivo" } }]);
  });

  it("ferma la coda senza cambiare expected quando lo stesso campo cambia anche sul server", async () => {
    const f = fixture(); const gate = deferred<CustomerMarketingAutomationConfiguration>();
    f.api.saveAutomation.mockImplementationOnce(async () => gate.promise);
    renderDom(<CustomerMarketingAutomationEditor api={f.api} storeId="store-a" initial={initial} coupons={[]} products={[]} onSaved={f.onSaved} />);
    editTitle("Primo titolo"); await waitFor(() => expect(f.api.saveAutomation).toHaveBeenCalledTimes(1));
    editTitle("Bozza da conservare"); gate.resolve({ ...initial, inactivityTitle: "Modifica remota" });
    await screen.findByRole("alert"); expect(title().value).toBe("Bozza da conservare");
    expect(f.api.saveAutomation).toHaveBeenCalledTimes(1);
  });

  it("riconcilia una risposta persa senza ripetere il commit", async () => {
    const f = fixture();
    f.api.saveAutomation.mockImplementationOnce(async () => { f.setSaved({ ...initial, inactivityTitle: "Confermato", birthdaySendTime: "15:00" }); throw new TypeError("Lost response"); });
    renderDom(<CustomerMarketingAutomationEditor api={f.api} storeId="store-a" initial={initial} coupons={[]} products={[]} onSaved={f.onSaved} />);
    editTitle("Confermato"); fireEvent.click(await screen.findByRole("button", { name: "Riprova salvataggio" }));
    await waitFor(() => expect(f.api.automation).toHaveBeenCalledWith("store-a"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(f.api.saveAutomation).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText<HTMLInputElement>("Orario messaggio compleanno").value).toBe("15:00");
  });

  it("un esito incerto con conflitto conserva la bozza senza nuovo salvataggio", async () => {
    const f = fixture();
    f.api.saveAutomation.mockRejectedValueOnce(new TypeError("Lost response"));
    f.api.automation.mockResolvedValue({ ...initial, inactivityTitle: "Titolo remoto" });
    renderDom(<CustomerMarketingAutomationEditor api={f.api} storeId="store-a" initial={initial} coupons={[]} products={[]} onSaved={f.onSaved} />);
    editTitle("Bozza locale"); fireEvent.click(await screen.findByRole("button", { name: "Riprova salvataggio" }));
    await screen.findByText(/Il campo è cambiato altrove/);
    expect(title().value).toBe("Bozza locale"); expect(f.api.saveAutomation).toHaveBeenCalledTimes(1);
  });

  it("ignora letture tardive e arresta richieste accodate quando cambia la sede", async () => {
    const f = fixture(); const gate = deferred<CustomerMarketingAutomationConfiguration>();
    f.api.saveAutomation.mockImplementationOnce(async () => gate.promise);
    const view = renderDom(<CustomerMarketingAutomationEditor key="store-a" api={f.api} storeId="store-a" initial={initial} coupons={[]} products={[]} onSaved={f.onSaved} />);
    editTitle("Primo titolo"); await waitFor(() => expect(f.api.saveAutomation).toHaveBeenCalledTimes(1));
    editTitle("Titolo accodato");
    view.rerender(<CustomerMarketingAutomationEditor key="store-a" api={f.api} storeId="store-a" initial={{ ...initial, inactivityTitle: "Lettura tardiva" }} coupons={[]} products={[]} onSaved={f.onSaved} />);
    expect(title().value).toBe("Titolo accodato");
    view.rerender(<CustomerMarketingAutomationEditor key="store-b" api={f.api} storeId="store-b" initial={initial} coupons={[]} products={[]} onSaved={f.onSaved} />);
    await Promise.resolve(); gate.resolve({ ...initial, inactivityTitle: "Primo titolo" });
    await Promise.resolve(); await Promise.resolve();
    expect(title().value).toBe(""); expect(f.api.saveAutomation).toHaveBeenCalledTimes(1); expect(f.onSaved).not.toHaveBeenCalled();
  });

  it("conserva una durata incompleta e protegge l’uscita", () => {
    const f = fixture();
    renderDom(<UnsavedChangesProvider><CustomerMarketingAutomationEditor api={f.api} storeId="store-a" initial={initial} coupons={[]} products={[]} onSaved={f.onSaved} /></UnsavedChangesProvider>);
    const duration = screen.getByLabelText("Durata coupon inattività (giorni)");
    fireEvent.change(duration, { target: { value: "" } }); fireEvent.blur(duration);
    expect(f.api.saveAutomation).not.toHaveBeenCalled();
    const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("mostra gli esiti incerti e i motivi senza presentarli come invii riusciti", () => {
    renderDom(<CustomerMarketingAutomationDeliveries customers={[{ id: "alice", name: "Alice" }]} deliveries={[
      { id: "one", customerId: "alice", type: "inactivity", scheduledAt: "2026-12-04T09:00:00Z", status: "uncertain", reason: null },
      { id: "two", customerId: "alice", type: "review", scheduledAt: "2026-12-05T09:00:00Z", status: "skipped", reason: "coupon_unavailable" }
    ]} />);
    expect(screen.getByText("Esito da verificare")).toBeTruthy(); expect(screen.queryByText("Inviato")).toBeNull();
    expect(screen.getByText("Coupon non disponibile")).toBeTruthy();
  });

  it("usa il trasporto same-origin con PATCH per le sole modifiche", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(initial), { status: 200 })); vi.stubGlobal("fetch", fetch);
    const api = createCustomerMarketingApi();
    await api.saveAutomation("store/a", { inactivityDays: { expected: 30, value: 90 } });
    expect(fetch).toHaveBeenCalledWith("/api/pilot/v1/pilot/stores/store%2Fa/marketing-automations", expect.objectContaining({ method: "PATCH", credentials: "same-origin", body: JSON.stringify({ inactivityDays: { expected: 30, value: 90 } }) }));
  });
});
