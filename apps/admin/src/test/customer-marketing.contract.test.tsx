import { afterEach, describe, expect, it, vi } from "vitest";
import type { CustomerCampaign, CustomerCampaignInput, CustomerDirectoryEntry, CustomerMarketingApi, CustomerMarketingAutomationConfiguration, CustomerPlan, CustomerPlansAdminApi, PromotionsApi } from "@pizzaos/domain";
import { cleanupDom, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom } from "@pizzaos/testing";
import { CustomerBirthdayEditor, CustomerCampaignEditor, CustomerMarketingPanel, CustomerPlanEditor, CustomersPanel } from "../features/customer-marketing";
import { AdminToastProvider } from "../composition/admin-toast";
import { UnsavedChangesProvider } from "../features/unsaved-changes";

const campaign: CustomerCampaign = { id: "campaign-a", revision: 3, title: "Titolo originale", body: "Messaggio originale", customerIds: null, couponId: null, scheduledAt: null, status: "draft" };
const plan: CustomerPlan = { id: "plan-a", revision: 4, name: "Piano esistente", priceCents: 1500, months: 1, recurring: true, kind: "percent", value: 1000, productIds: [], orderLimit: null, published: false };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes; }); return { promise, resolve }; }
function fixture() {
  let saved = structuredClone(campaign);
  const api: CustomerMarketingApi = {
    automation: vi.fn(async () => ({ inactivityEnabled: false, inactivityDays: 30 as const, inactivityCouponId: null, inactivityTitle: "", inactivityBody: "", inactivityValidityDays: 14, inactivitySendTime: "10:00", reviewCouponEnabled: false, reviewCouponId: null, reviewValidityDays: 14, reviewSendTime: "10:00", birthdaySendTime: "10:00" })),
    saveAutomation: vi.fn(async () => { throw new Error("Unexpected automation save"); }),
    automationDeliveries: vi.fn(async () => []),
    reviewRequest: vi.fn(async () => ({ enabled: false, googleReviewUrl: null })),
    saveReviewRequest: vi.fn(async (_store, input) => ({ enabled: input.enabled?.value ?? false, googleReviewUrl: input.googleReviewUrl?.value ?? null })),
    customers: vi.fn(async () => []), correctBirthDate: vi.fn(async () => { throw new Error("Unexpected correction"); }),
    assignCoupon: vi.fn(async () => undefined), campaigns: vi.fn(async () => [structuredClone(saved)]),
    saveCampaign: vi.fn(async (_storeId, input) => {
      saved = { id: input.id ?? "created-a", revision: input.id ? (input.revision ?? 0) + 1 : 0, title: input.title, body: input.body, customerIds: input.customerIds, couponId: input.couponId, scheduledAt: input.scheduledAt, status: "draft" };
      return structuredClone(saved);
    }),
    preview: vi.fn(async () => [{ customerId: "alice", channel: "email" as const, status: "eligible" as const }]),
    send: vi.fn(async () => { saved = { ...saved, revision: saved.revision + 1, status: "scheduled" }; return structuredClone(saved); }),
    reconcile: vi.fn(async () => undefined),
    birthday: vi.fn(async () => ({ revision: 0, enabled: false, title: "", body: "", couponId: null, daysBefore: 0, daysAfter: 0 })),
    saveBirthday: vi.fn(async (_store, input) => ({ ...input, revision: input.revision + 1 }))
  };
  return { api, saved: () => saved, onSaved: vi.fn(), setSaved: (value: CustomerCampaign) => { saved = value; } };
}
afterEach(() => { cleanupDom(); vi.restoreAllMocks(); });

describe("marketing operativo: autosalvataggio e conferme", () => {
  it("non presenta configurazione e coupon della sede precedente mentre carica la nuova sede", async () => {
    const f = fixture();
    const defaults = await f.api.automation("store-a");
    const next = deferred<CustomerMarketingAutomationConfiguration>();
    vi.mocked(f.api.automation).mockImplementation(async storeId => storeId === "store-b" ? next.promise : { ...defaults, inactivityTitle: "Titolo sede A" });
    const plansApi: CustomerPlansAdminApi = { plans: vi.fn(async () => []), savePlan: vi.fn(), publish: vi.fn(), withdrawalNotices: vi.fn(async () => []), memberships: vi.fn(async () => []), refund: vi.fn() };
    const promotionsApi: PromotionsApi = { configuration: vi.fn(async () => ({ program: { enabled: false, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 0 }, coupons: [], usage: [] })), saveProgram: vi.fn(), saveCoupon: vi.fn(), wallet: vi.fn() };
    const view = renderDom(<CustomerMarketingPanel api={f.api} plansApi={plansApi} promotionsApi={promotionsApi} storeId="store-a" products={[]} />);
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("Titolo recupero inattività").value).toBe("Titolo sede A"));
    view.rerender(<CustomerMarketingPanel api={f.api} plansApi={plansApi} promotionsApi={promotionsApi} storeId="store-b" products={[]} />);
    expect(screen.queryByLabelText("Titolo recupero inattività")).toBeNull();
    next.resolve({ ...defaults, inactivityTitle: "Titolo sede B" });
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>("Titolo recupero inattività").value).toBe("Titolo sede B"));
    expect(f.api.saveAutomation).not.toHaveBeenCalled();
  });

  it("salva il testo al blur con la revisione corrente e richiede anteprima prima dell'invio", async () => {
    const f = fixture(); vi.spyOn(window, "confirm").mockReturnValue(true);
    renderDom(<CustomerCampaignEditor api={f.api} storeId="store-a" initial={campaign} customers={[]} coupons={[]} onSaved={f.onSaved} />);
    const title = screen.getByLabelText<HTMLInputElement>("Titolo campagna");
    fireEvent.change(title, { target: { value: "Titolo modificato" } });
    expect(f.api.saveCampaign).not.toHaveBeenCalled(); fireEvent.blur(title);
    await waitFor(() => expect(f.api.saveCampaign).toHaveBeenCalledWith("store-a", expect.objectContaining({ id: campaign.id, revision: 3, title: "Titolo modificato" })));
    const send = screen.getByRole<HTMLButtonElement>("button", { name: "Conferma invio" });
    expect(send.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Anteprima destinatari" }));
    await screen.findByText("alice");
    expect(send.disabled).toBe(false); fireEvent.click(send);
    await waitFor(() => expect(f.api.send).toHaveBeenCalledWith("store-a", campaign.id, 4, expect.any(String)));
    expect(window.confirm).toHaveBeenCalled();
  });

  it("preserva l'ultima modifica accodata quando arriva la risposta precedente", async () => {
    const f = fixture(); const gate = deferred<CustomerCampaign>();
    vi.mocked(f.api.saveCampaign).mockImplementationOnce(async () => gate.promise);
    renderDom(<CustomerCampaignEditor api={f.api} storeId="store-a" initial={campaign} customers={[]} coupons={[]} onSaved={f.onSaved} />);
    const title = screen.getByLabelText<HTMLInputElement>("Titolo campagna");
    fireEvent.change(title, { target: { value: "Prima locale" } }); fireEvent.blur(title);
    await waitFor(() => expect(f.api.saveCampaign).toHaveBeenCalledTimes(1));
    fireEvent.change(title, { target: { value: "Seconda locale" } }); fireEvent.blur(title);
    gate.resolve({ ...campaign, revision: 4, title: "Prima locale" });
    await waitFor(() => expect(f.api.saveCampaign).toHaveBeenCalledTimes(2));
    expect(vi.mocked(f.api.saveCampaign).mock.calls[1]?.[1]).toMatchObject({ revision: 4, title: "Seconda locale" });
    expect(title.value).toBe("Seconda locale");
  });

  it("mantiene la bozza su conflitto senza acquisire revisioni nuove o inviare la coda", async () => {
    const f = fixture(); const gate = deferred<CustomerCampaign>();
    vi.mocked(f.api.saveCampaign).mockImplementationOnce(async () => gate.promise);
    renderDom(<CustomerCampaignEditor api={f.api} storeId="store-a" initial={campaign} customers={[]} coupons={[]} onSaved={f.onSaved} />);
    const title = screen.getByLabelText<HTMLInputElement>("Titolo campagna");
    fireEvent.change(title, { target: { value: "Prima locale" } }); fireEvent.blur(title);
    await waitFor(() => expect(f.api.saveCampaign).toHaveBeenCalledTimes(1));
    fireEvent.change(title, { target: { value: "Seconda locale" } }); fireEvent.blur(title);
    gate.resolve({ ...campaign, revision: 4, title: "Valore remoto in conflitto" });
    await screen.findByRole("alert");
    expect(title.value).toBe("Seconda locale");
    expect(f.api.saveCampaign).toHaveBeenCalledTimes(1);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Conferma invio" }).disabled).toBe(true);
  });

  it("riconosce una risposta persa dopo commit con rilettura prima di riprendere la coda", async () => {
    const f = fixture();
    vi.mocked(f.api.saveCampaign).mockImplementationOnce(async (_store, input) => {
      f.setSaved({ ...campaign, revision: 4, title: input.title }); throw new TypeError("Lost response");
    });
    renderDom(<CustomerCampaignEditor api={f.api} storeId="store-a" initial={campaign} customers={[]} coupons={[]} onSaved={f.onSaved} />);
    const title = screen.getByLabelText<HTMLInputElement>("Titolo campagna");
    fireEvent.change(title, { target: { value: "Salvato sul server" } }); fireEvent.blur(title);
    fireEvent.click(await screen.findByRole("button", { name: "Riprova salvataggio" }));
    await waitFor(() => expect(f.api.campaigns).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(f.api.saveCampaign).toHaveBeenCalledTimes(1);
    expect(title.value).toBe("Salvato sul server");
  });

  it("non sovrascrive una bozza locale con una lettura tardiva e ferma la coda allo smontaggio", async () => {
    const f = fixture(); const gate = deferred<CustomerCampaign>();
    vi.mocked(f.api.saveCampaign).mockImplementationOnce(async () => gate.promise);
    const view = renderDom(<CustomerCampaignEditor api={f.api} storeId="store-a" initial={campaign} customers={[]} coupons={[]} onSaved={f.onSaved} />);
    const title = screen.getByLabelText<HTMLInputElement>("Titolo campagna");
    fireEvent.change(title, { target: { value: "Prima locale" } }); fireEvent.blur(title);
    await waitFor(() => expect(f.api.saveCampaign).toHaveBeenCalledTimes(1));
    fireEvent.change(title, { target: { value: "Seconda locale" } }); fireEvent.blur(title);
    view.rerender(<CustomerCampaignEditor api={f.api} storeId="store-a" initial={{ ...campaign, revision: 9, title: "Lettura remota tardiva" }} customers={[]} coupons={[]} onSaved={f.onSaved} />);
    expect(title.value).toBe("Seconda locale");
    view.unmount(); await Promise.resolve();
    gate.resolve({ ...campaign, revision: 4, title: "Prima locale" });
    await Promise.resolve(); await Promise.resolve();
    expect(f.api.saveCampaign).toHaveBeenCalledTimes(1);
    expect(f.onSaved).not.toHaveBeenCalled();
  });

  it("crea una bozza nuova con token stabile anche dopo una risposta persa", async () => {
    const f = fixture(); const commands: CustomerCampaignInput[] = [];
    vi.mocked(f.api.saveCampaign).mockImplementation(async (_store, input) => {
      commands.push(input);
      const saved = { ...campaign, id: "created-a", revision: 0, title: input.title, body: input.body };
      if (commands.length === 1) { f.setSaved(saved); throw new TypeError("Lost creation response"); }
      return saved;
    });
    renderDom(<CustomerCampaignEditor api={f.api} storeId="store-a" initial={null} customers={[]} coupons={[]} onSaved={f.onSaved} />);
    fireEvent.change(screen.getByLabelText("Titolo campagna"), { target: { value: "Nuova offerta" } }); fireEvent.blur(screen.getByLabelText("Titolo campagna"));
    expect(f.api.saveCampaign).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Messaggio"), { target: { value: "Contenuto dell'offerta" } }); fireEvent.blur(screen.getByLabelText("Messaggio"));
    fireEvent.click(await screen.findByRole("button", { name: "Riprova salvataggio" }));
    await waitFor(() => expect(commands).toHaveLength(2));
    expect(commands[0]?.requestId).toBeTruthy(); expect(commands[1]).toEqual(commands[0]);
    expect(f.api.campaigns).toHaveBeenCalled();
  });

  it("salva il piano in bozza e richiede conferma prima di pubblicare le condizioni", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const api: CustomerPlansAdminApi = {
      plans: vi.fn(async () => [plan]), savePlan: vi.fn(async (_store, input) => ({ ...plan, ...input, revision: 5, published: false })),
      publish: vi.fn(async () => ({ ...plan, name: "Piano aggiornato", revision: 6, published: true })), withdrawalNotices: vi.fn(async () => []), memberships: vi.fn(async () => []), refund: vi.fn(async () => { throw new Error("Unexpected refund"); })
    };
    renderDom(<CustomerPlanEditor api={api} storeId="store-a" initial={plan} products={[]} onSaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Nome piano"), { target: { value: "Piano aggiornato" } });
    expect(api.savePlan).not.toHaveBeenCalled(); fireEvent.blur(screen.getByLabelText("Nome piano"));
    await waitFor(() => expect(api.savePlan).toHaveBeenCalledWith("store-a", expect.objectContaining({ id: plan.id, revision: 4, name: "Piano aggiornato" })));
    fireEvent.click(screen.getByRole("button", { name: "Pubblica piano" }));
    await waitFor(() => expect(api.publish).toHaveBeenCalledWith("store-a", plan.id, 5));
    expect(window.confirm).toHaveBeenCalled();
  });

  it("una rilettura di riconciliazione terminata dopo l'unmount non riavvia la creazione", async () => {
    const f = fixture(); const gate = deferred<CustomerCampaign[]>();
    vi.mocked(f.api.saveCampaign).mockRejectedValueOnce(new TypeError("Lost creation response"));
    vi.mocked(f.api.campaigns).mockImplementationOnce(async () => gate.promise);
    const view = renderDom(<CustomerCampaignEditor api={f.api} storeId="store-a" initial={null} customers={[]} coupons={[]} onSaved={f.onSaved} />);
    fireEvent.change(screen.getByLabelText("Titolo campagna"), { target: { value: "Nuova offerta" } });
    fireEvent.change(screen.getByLabelText("Messaggio"), { target: { value: "Messaggio" } }); fireEvent.blur(screen.getByLabelText("Messaggio"));
    fireEvent.click(await screen.findByRole("button", { name: "Riprova salvataggio" }));
    await waitFor(() => expect(f.api.campaigns).toHaveBeenCalledTimes(1));
    view.unmount(); await Promise.resolve(); gate.resolve([]);
    await Promise.resolve(); await Promise.resolve();
    expect(f.api.saveCampaign).toHaveBeenCalledTimes(1);
    expect(f.onSaved).not.toHaveBeenCalled();
  });

  it("conferma l'attivazione compleanno dopo la configurazione e salva alla revisione corrente", async () => {
    const f = fixture(); vi.spyOn(window, "confirm").mockReturnValue(true);
    const initial = { revision: 5, enabled: false, title: "Compleanno", body: "Messaggio configurato", couponId: "coupon-a", daysBefore: 1, daysAfter: 3 };
    renderDom(<CustomerBirthdayEditor api={f.api} storeId="store-a" initial={initial} coupons={[]} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("Campagna di compleanno attiva"));
    await waitFor(() => expect(f.api.saveBirthday).toHaveBeenCalledWith("store-a", { ...initial, enabled: true }));
    expect(window.confirm).toHaveBeenCalled();
  });

  it("la directory corregge la nascita con precondizione originale e non ripropone coupon personali come template", async () => {
    const f = fixture(); vi.spyOn(window, "confirm").mockReturnValue(true);
    const customer: CustomerDirectoryEntry = { id: "alice", name: "Alice", email: "alice@example.test", phone: "3331111111", birthDate: "28/02", birthdayRevision: 3, communications: { email: true, push: false } };
    vi.mocked(f.api.customers).mockResolvedValue([customer, { ...customer, id: "bob", name: "Bob", email: "bob@example.test", birthDate: null }]);
    vi.mocked(f.api.correctBirthDate).mockResolvedValue({ ...customer, birthDate: "01/03" });
    const classification = { classification: vi.fn(async () => ({ tags: [], customers: {} })), saveClassification: vi.fn(), saveTag: vi.fn() };
    const template = { id: "coupon-a", code: "PUBBLICO", active: true, kind: "fixed" as const, value: 100, startsAt: null, endsAt: null, minimumCents: 0, productIds: [], globalLimit: null, perCustomerLimit: null, revision: 1 };
    const promotionsApi: PromotionsApi = { configuration: vi.fn(async () => ({ program: { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 1 }, coupons: [template, { ...template, id: "private-a", code: "PERSONALE", customerIds: ["alice"] }], usage: [] })), saveProgram: vi.fn(), saveCoupon: vi.fn(), wallet: vi.fn() };
    renderDom(<AdminToastProvider><UnsavedChangesProvider><CustomersPanel api={f.api} classification={classification} promotionsApi={promotionsApi} storeId="store-a" refreshVersion={0} /></UnsavedChangesProvider></AdminToastProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Gestisci Bob" }));
    await screen.findByRole("heading", { name: "Bob" });
    expect(screen.queryByLabelText("Compleanno (GG/MM)")).toBeNull();
    expect(screen.queryByRole("button", { name: "Conferma correzione" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Gestisci Alice" }));
    const birth = screen.getByLabelText("Compleanno (GG/MM)"); fireEvent.change(birth, { target: { value: "01/03" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma correzione" }));
    await waitFor(() => expect(f.api.correctBirthDate).toHaveBeenCalledWith("store-a", "alice", { revision: 3, expected: "28/02", value: "01/03" }));
    await screen.findByText("01/03");
    const coupons = screen.getByLabelText<HTMLSelectElement>("Coupon da assegnare al cliente");
    expect([...coupons.options].map(option => option.value)).toEqual(["", "coupon-a"]);
  });

  it("legge gli avvisi della sola sede, recupera un errore e non richiede rimborsi", async () => {
    const f = fixture();
    const plansApi: CustomerPlansAdminApi = { plans: vi.fn(async () => []), savePlan: vi.fn(), publish: vi.fn(),
      withdrawalNotices: vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce([{
        membershipId: "member", customerId: "alice", name: "Alice", transmittedAt: "2026-12-04T12:00:00Z",
        storeId: "store-a", text: "Dichiarazione originale"
      }]).mockResolvedValue([]), memberships: vi.fn(async () => []), refund: vi.fn() };
    const promotionsApi: PromotionsApi = { configuration: vi.fn(async () => ({ program: { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 1 }, coupons: [], usage: [] })), saveProgram: vi.fn(), saveCoupon: vi.fn(), wallet: vi.fn() };
    const panel = (storeId: string) => <CustomerMarketingPanel api={f.api} plansApi={plansApi} promotionsApi={promotionsApi} storeId={storeId} products={[]} />;
    const ui = renderDom(panel("store-a"));
    await screen.findByText(/Impossibile leggere i recessi/);
    fireEvent.click(screen.getByText("Aggiorna recessi"));
    fireEvent.click(await screen.findByText(/Alice · .*Dichiarazione di recesso/));
    expect(screen.getByText("Dichiarazione originale")).toBeTruthy();
    ui.rerender(panel("store-b"));
    expect(screen.queryByText("Dichiarazione originale")).toBeNull();
    await waitFor(() => expect(plansApi.withdrawalNotices).toHaveBeenLastCalledWith("store-b"));
    expect(plansApi.refund).not.toHaveBeenCalled();
  });

  it("riconcilia il rimborso assistito prima di ripeterlo e non annuncia una revoca anticipata", async () => {
    const f = fixture(); vi.spyOn(window, "confirm").mockReturnValue(true);
    const membership = { id: "membership-a", customerId: "alice", plan, status: "active" as const, startsAt: "2026-12-04T12:00:00Z", endsAt: "2027-01-04T12:00:00Z", cancelAtPeriodEnd: false, usedOrders: 1, heldOrders: 0 };
    const plansApi: CustomerPlansAdminApi = { plans: vi.fn(async () => [plan]), savePlan: vi.fn(), publish: vi.fn(), withdrawalNotices: vi.fn(async () => []), memberships: vi.fn(async () => [membership]), refund: vi.fn(async () => membership) };
    const promotionsApi: PromotionsApi = { configuration: vi.fn(async () => ({ program: { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 1 }, coupons: [], usage: [] })), saveProgram: vi.fn(), saveCoupon: vi.fn(), wallet: vi.fn() };
    renderDom(<CustomerMarketingPanel api={f.api} plansApi={plansApi} promotionsApi={promotionsApi} storeId="store-a" products={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Rimborsa periodo" }));
    await screen.findByText(/Esito del rimborso da verificare/);
    vi.mocked(plansApi.memberships).mockResolvedValue([{ ...membership, status: "refunded" }]);
    fireEvent.click(screen.getByRole("button", { name: "Verifica rimborso" }));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Rimborsa periodo" }).disabled).toBe(true));
    expect(plansApi.refund).toHaveBeenCalledTimes(1);
    expect(plansApi.memberships).toHaveBeenCalledTimes(2);
  });

  it("un rimborso definitivamente fallito richiede nuova conferma e una nuova chiave", async () => {
    const f = fixture(); vi.spyOn(window, "confirm").mockReturnValue(true);
    const membership = { id: "membership-a", customerId: "alice", plan, status: "active" as const, startsAt: "2026-12-04T12:00:00Z", endsAt: "2027-01-04T12:00:00Z", cancelAtPeriodEnd: false, usedOrders: 0, heldOrders: 0 };
    const plansApi: CustomerPlansAdminApi = { plans: vi.fn(async () => [plan]), savePlan: vi.fn(), publish: vi.fn(), withdrawalNotices: vi.fn(async () => []), memberships: vi.fn(async () => [membership]),
      refund: vi.fn().mockResolvedValueOnce({ ...membership, refundFailed: true }).mockResolvedValueOnce({ ...membership, status: "refunded", refundFailed: false }) };
    const promotionsApi: PromotionsApi = { configuration: vi.fn(async () => ({ program: { enabled: true, pointsPerEuro: 1, rewardPoints: 100, rewardCents: 500, revision: 1 }, coupons: [], usage: [] })), saveProgram: vi.fn(), saveCoupon: vi.fn(), wallet: vi.fn() };
    renderDom(<CustomerMarketingPanel api={f.api} plansApi={plansApi} promotionsApi={promotionsApi} storeId="store-a" products={[]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Rimborsa periodo" }));
    await screen.findByRole("button", { name: "Riprova rimborso" });
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Riprova rimborso" }));
    await waitFor(() => expect(plansApi.refund).toHaveBeenCalledTimes(2));
    const calls = vi.mocked(plansApi.refund).mock.calls;
    expect(calls[0]?.[2]).not.toBe(calls[1]?.[2]);
    expect(window.confirm).toHaveBeenCalledTimes(2);
  });
});
