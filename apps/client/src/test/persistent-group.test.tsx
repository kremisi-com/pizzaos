import { savedCustomerContact } from "./fixtures/saved-customer-contact";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { GroupOrderingApi, GroupSnapshot, IndividualApi, IndividualCheckoutResult, IndividualOrder, IndividualStore } from "@pizzaos/domain";
import { cleanupDom as cleanup, renderDom as render, domScreen as screen, domFireEvent as fireEvent, domWaitFor as waitFor, domWithin as within } from "@pizzaos/testing";
import { PersistentGroupScreen } from "../features/group-order/components/persistent-group-screen";
import { createGroupOrderingApi } from "../composition/api/group-ordering-api";

const stripe = vi.hoisted(() => ({ confirm: vi.fn<(secret: string) => Promise<void>>(async () => {}), unmount: vi.fn() }));
vi.mock("../features/individual-ordering", async importOriginal => {
  const actual = await importOriginal<typeof import("../features/individual-ordering")>();
  const React = await import("react");
  function FakeStripe({ onReady }: { onReady: (confirm: ((secret: string) => Promise<void>) | null) => void }) {
    React.useEffect(() => { onReady(stripe.confirm); return () => { stripe.unmount(); onReady(null); }; }, [onReady]);
    return <div aria-label="Dati carta sicuri" />;
  }
  return { ...actual, IndividualStripeFields: FakeStripe };
});
const store: IndividualStore = { id: "store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true, ingredients: [], deliveryBands: [],
  slots: [{ id: "slot", startsAt: "2030-11-05T19:00:00Z", capacity: 20 }],
  products: [{ id: "pizza", name: "Pizza", description: "Pomodoro", priceCents: 800, available: true, ingredients: {}, allergens: ["glutine"], options: [{ id: "olive", name: "Olive", priceCents: 100, ingredients: {} }] }] };
const initial: GroupSnapshot = { id: "group", name: "Basilico Vivace", storeId: "store", status: "open", revision: 2, inviteToken: "invitation-secret",
  participants: [{ id: "alice", name: "Alice", host: true, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Ben cotta" }] },
    { id: "marco", name: "Marco", host: false, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Senza sale" }] }],
  role: "host", participantId: "alice" };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); stripe.confirm.mockClear(); stripe.unmount.mockClear(); window.history.replaceState(null, "", "/"); });

function ports(group: GroupSnapshot = initial) {
  let current = structuredClone(group);
  const unexpected = async (): Promise<never> => { throw new Error("Unexpected public port call"); };
  const individualApi: IndividualApi = { session: vi.fn(async () => ({ actor: { id: "alice", name: "Alice", email: "alice@example.test" }, superadmin: false, storeIds: [] })),
    stores: vi.fn(async () => [store]), catalog: vi.fn(async () => store), quote: unexpected, checkout: unexpected, orders: vi.fn(async () => []), reconcile: unexpected,
    action: unexpected, notes: unexpected, saveStore: unexpected, invite: unexpected };
  const api: GroupOrderingApi = {
    context: vi.fn(async () => ({ activeId: current.id, groups: [current] })), transfer: vi.fn(async () => current), leave: vi.fn(async () => ({ activeId: null, groups: [] })), cancel: vi.fn(async () => ({ ...current, status: "cancelled" as const })),
    create: vi.fn(async () => current), read: vi.fn(async () => current), join: vi.fn(async () => current),
    rename: vi.fn(async (_id, input) => { current = { ...current, revision: current.revision + 1, participants: current.participants.map(person => person.id === current.participantId ? { ...person, name: input.name } : person) }; return current; }),
    replaceLines: vi.fn(async (_id, input) => { current = { ...current, revision: current.revision + 1, participants: current.participants.map(person => person.id === input.participantId ? { ...person, lines: input.lines } : person) }; return current; }),
    removeParticipant: vi.fn(async () => current), close: vi.fn(async () => { current = { ...current, status: "closed", revision: current.revision + 1 }; return current; }),
    quote: vi.fn(async () => ({ revision: current.revision, prepaidCents: 800, remainingCents: 800,
      quote: { fingerprint: "server-quote", subtotalCents: 1600, deliveryCents: 0, totalCents: 1600, slotId: "slot", slotStartsAt: "2030-11-05T19:00:00Z",
        lines: [{ productId: "pizza", name: "Pizza", quantity: 2, unitCents: 800, optionIds: [], notes: "Per Alice e Marco" }] } })),
    checkout: vi.fn(unexpected), recover: vi.fn(unexpected),
    payShare: vi.fn(async () => ({ group: current, payment: { id: "share", participantId: "alice", amountCents: 800, status: "requires_action" as const }, clientSecret: "transient-only" })),
    reconcileShare: vi.fn(async () => ({ group: current, payment: { id: "share", participantId: "alice", amountCents: 800, status: "paid" as const } })),
    refundShare: vi.fn(async () => current)
  };
  return { api, individualApi };
}

describe("carrello condiviso persistente", () => {
  it("associa il PDF al gruppo della sede pilota", async () => {
    const { api, individualApi } = ports({ ...initial, storeId: "verifica-online" });
    const venue = { ...store, id: "verifica-online" };
    vi.mocked(individualApi.catalog).mockResolvedValue(venue);
    vi.mocked(individualApi.stores).mockResolvedValue([venue]);
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    expect(await screen.findByRole("link", { name: "Privacy La Pizza Speciale" })).toBeTruthy();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("verifica il prezzo del primo prodotto anche se il gruppo vuoto espone già lo stato prezzi", async () => {
    const empty: GroupSnapshot = { ...initial,
      participants: initial.participants.map(person => ({ ...person, lines: [] })),
      prices: { revision: "vuoto", expiresAt: null, canExtend: false, reviewRequired: false, changes: [], catalog: store } };
    const { api, individualApi } = ports(empty);
    api.prices = vi.fn(async () => empty);
    render(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="group" view="menu" />);
    expect(screen.queryByRole("region", { name: "Verifica del carrello" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /^Aggiungi Pizza$/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Aggiungi$/ }));
    await waitFor(() => expect(api.replaceLines).toHaveBeenCalledWith("group", expect.objectContaining({ expectedPrices: [800] })));
  });

  it("richiede la presa visione PizzaOS al titolare prima del nuovo ordine di gruppo", async () => {
    const { api, individualApi } = ports();
    const documents = { termsVersion: "1", privacyVersion: "2", registration: false, termsAccepted: true, privacyRead: false };
    const session = await individualApi.session();
    individualApi.session = async () => ({ ...session, documents });
    individualApi.confirmDocuments = vi.fn(async () => ({ ...documents, privacyRead: true }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    const check = await screen.findByRole("checkbox", { name: /Ho preso visione/ });
    const confirm = await screen.findByRole<HTMLButtonElement>("button", { name: "Conferma e invia ordine" });
    expect(confirm.disabled).toBe(true);
    fireEvent.click(check);
    fireEvent.click(screen.getByRole("button", { name: "Conferma documenti" }));
    await waitFor(() => expect(confirm.disabled).toBe(false));
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("aggiorna il timer del gruppo da una rilettura senza fascia o comandi di proroga", async () => {
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const extendedAt = new Date(Date.parse(expiresAt) + 5 * 60_000).toISOString();
    const host = { ...initial, prices: { revision: "listino-prima", expiresAt, canExtend: true, reviewRequired: false, changes: [], catalog: store } };
    const guest: GroupSnapshot = { ...host, role: "participant", participantId: "marco" };
    const hostPorts = ports(host);
    const guestPorts = ports(guest);
    const creator = render(<PersistentGroupScreen {...hostPorts} groupId="group" view="cart" />);
    const participant = render(<PersistentGroupScreen {...guestPorts} groupId="group" view="cart" />);
    const hostView = within(creator.container);
    const guestView = within(participant.container);
    expect((await hostView.findByRole("timer")).getAttribute("datetime")).toBe(expiresAt);
    expect((await guestView.findByRole("timer")).getAttribute("datetime")).toBe(expiresAt);
    expect(hostView.queryByRole("region", { name: "Verifica del carrello" })).toBeNull();
    expect(guestView.queryByRole("region", { name: "Verifica del carrello" })).toBeNull();
    expect(hostView.queryByRole("button", { name: /Proroga/ })).toBeNull();
    expect(guestView.queryByRole("button", { name: /Proroga/ })).toBeNull();
    vi.mocked(hostPorts.api.read).mockResolvedValue({ ...host, revision: host.revision + 1,
      prices: { ...host.prices, revision: "listino-prorogato", expiresAt: extendedAt, canExtend: false } });
    creator.rerender(<PersistentGroupScreen {...hostPorts} groupId="group" view="cart" refreshVersion={1} />);
    await waitFor(() => expect(hostView.getByRole("timer").getAttribute("datetime")).toBe(extendedAt));
    expect(guestView.queryByRole("button", { name: "Proroga di 5 minuti" })).toBeNull();
  });

  it.each(["customization_changed", "product_unavailable", "inventory_changed"])("porta al carrello per %s senza ripetere una verifica identica", async code => {
    const { api, individualApi } = ports();
    vi.mocked(api.quote).mockRejectedValue(Object.assign(new Error("Conflitto"), { code }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    const correction = await screen.findByRole("link", { name: "Correggi il carrello" });
    expect(correction.getAttribute("href")).toBe("/ordina/carrello");
    expect(screen.queryByRole("button", { name: "Riprova caricamento" })).toBeNull();
    expect(screen.getByRole("button", { name: "Conferma e invia ordine" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("link", { name: "Privacy Policy PizzaOS" }).getAttribute("href")).toBe("/privacy/pizzaos.pdf");
    expect(api.quote).toHaveBeenCalledTimes(1);
    expect(api.replaceLines).not.toHaveBeenCalled();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it.each(["slot_unavailable", "outside_delivery_area", "coupon_unavailable", "unauthorized", "invalid_input", "revision_conflict"])("non propone un retry tecnico per %s", async code => {
    const { api, individualApi } = ports();
    vi.mocked(api.quote).mockRejectedValue(Object.assign(new Error("Scelte da correggere"), { code }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "Riprova caricamento" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Correggi il carrello" })).toBeNull();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it.each(["service_unavailable", "internal_error", "rate_limited", "network"])("ripete la sola verifica dopo un errore tecnico %s", async code => {
    const { api, individualApi } = ports();
    const failure = code === "network" ? new TypeError("Failed to fetch") : Object.assign(new Error("Servizio interrotto"), { code });
    vi.mocked(api.quote).mockRejectedValueOnce(failure);
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    fireEvent.click(await screen.findByRole("button", { name: "Riprova caricamento" }));
    await screen.findByLabelText("Riepilogo da confermare");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Riprova caricamento" })).toBeNull();
    expect(api.quote).toHaveBeenCalledTimes(2);
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("rimuove il conflitto dopo una revisione corretta senza inviare l’ordine", async () => {
    const { api, individualApi } = ports();
    vi.mocked(api.quote).mockRejectedValueOnce(Object.assign(new Error("Extra non più disponibile"), { code: "customization_changed" }));
    const view = render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByRole("link", { name: "Correggi il carrello" });
    vi.mocked(api.read).mockResolvedValue({ ...structuredClone(initial), revision: 3 });
    const nextQuote = await api.quote("group", { revision: 3, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(api.quote).mockResolvedValue({ ...nextQuote, revision: 3 });
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" refreshVersion={1} />);
    await screen.findByLabelText("Riepilogo da confermare");
    expect(screen.queryByRole("link", { name: "Correggi il carrello" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(api.quote).toHaveBeenLastCalledWith("group", expect.objectContaining({ revision: 3 }));
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it.each([false, true])("una rilettura concorrente con revisione nuova=%s non perde il controllo finale", async changed => {
    const { api, individualApi } = ports();
    const baseline = await api.quote("group", { revision: 2, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(individualApi.catalog).mockImplementation(async () => structuredClone(store));
    vi.mocked(api.checkout).mockImplementation(() => new Promise(() => {}));
    const view = render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    const confirm = screen.getByRole("button", { name: "Conferma e invia ordine" });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    let finishRead: ((value: GroupSnapshot) => void) | undefined;
    vi.mocked(api.read).mockImplementationOnce(() => new Promise(resolve => { finishRead = resolve; }));
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" refreshVersion={1} />);
    await waitFor(() => expect(finishRead).toBeDefined());
    let finishQuote: ((value: typeof baseline) => void) | undefined;
    vi.mocked(api.quote).mockImplementationOnce(() => new Promise(resolve => { finishQuote = resolve; }));
    fireEvent.click(confirm);
    await waitFor(() => expect(finishQuote).toBeDefined());
    const revision = changed ? 3 : 2;
    vi.mocked(api.quote).mockResolvedValue({ ...baseline, revision });
    await act(async () => { finishRead?.({ ...structuredClone(initial), revision }); });
    await act(async () => { finishQuote?.(baseline); });
    if (changed) {
      await waitFor(() => expect(api.quote).toHaveBeenLastCalledWith("group", expect.objectContaining({ revision: 3 })));
      expect(api.checkout).not.toHaveBeenCalled();
    } else await waitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1));
  });

  it.each([
    { name: "aumento del totale", totalCents: 1700, prepaidCents: 800, remainingCents: 900 },
    { name: "riduzione del totale", totalCents: 1500, prepaidCents: 800, remainingCents: 700 },
    { name: "nuovo anticipo a totale invariato", totalCents: 1600, prepaidCents: 1000, remainingCents: 600 }
  ])("ricontrolla alla conferma e richiede nuovo consenso per $name", async change => {
    const { api, individualApi } = ports();
    const baseline = await api.quote("group", { revision: 2, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(api.quote).mockClear();
    vi.mocked(api.checkout).mockImplementation(() => new Promise(() => {}));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    const confirm = screen.getByRole("button", { name: "Conferma e invia ordine" });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    expect(screen.queryByRole("button", { name: "Verifica totale gruppo" })).toBeNull();
    const updated = { ...baseline, prepaidCents: change.prepaidCents, remainingCents: change.remainingCents,
      quote: { ...baseline.quote, fingerprint: "updated-group-quote", totalCents: change.totalCents } };
    vi.mocked(api.quote).mockResolvedValue(updated);
    const callsBefore = vi.mocked(api.quote).mock.calls.length;
    fireEvent.click(confirm);
    await screen.findAllByText("Il totale è cambiato. Controlla il riepilogo e conferma di nuovo.");
    expect(api.quote).toHaveBeenCalledTimes(callsBefore + 1);
    expect(api.checkout).not.toHaveBeenCalled();
    expect(stripe.confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    fireEvent.click(confirm);
    await waitFor(() => expect(api.checkout).toHaveBeenCalledWith("group", expect.objectContaining({
      fingerprint: "updated-group-quote", revision: 2, method: "cash"
    })));
    expect(api.quote).toHaveBeenCalledTimes(callsBefore + 2);
    expect(api.checkout).toHaveBeenCalledTimes(1);
  });

  it("simula il saldo senza aprire Stripe", async () => {
    const { api, individualApi } = ports();
    vi.mocked(individualApi.catalog).mockResolvedValue({ ...store, acceptingCards: false, simulatedCard: true });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    fireEvent.click(screen.getByRole("radio", { name: "Carta" }));
    expect(screen.queryByLabelText("Dati carta sicuri")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Simula pagamento" }));
    await waitFor(() => expect(api.checkout).toHaveBeenCalledWith("group", expect.objectContaining({ simulation: "paid" })));
  });

  it("annulla e rifiuta una quota simulata senza Stripe", async () => {
    const group: GroupSnapshot = { ...initial, role: "participant" };
    const { api, individualApi } = ports(group);
    vi.mocked(individualApi.catalog).mockResolvedValue({ ...store, acceptingCards: false, simulatedCard: true });
    vi.mocked(api.payShare).mockResolvedValue({ group, payment: { id: "share", participantId: "alice", amountCents: 800, status: "failed", simulatedCard: true } });
    render(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="group" view="cart" />);
    fireEvent.click(await screen.findByRole("button", { name: "Paga la mia quota" }));
    fireEvent.click(await screen.findByRole("button", { name: "Annulla" }));
    expect(api.payShare).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Paga la mia quota" }));
    expect(screen.queryByLabelText("Dati carta sicuri")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Simula rifiuto" }));
    await waitFor(() => expect(api.payShare).toHaveBeenCalledWith("group", expect.objectContaining({ simulation: "declined", expectedCents: 800 })));
    expect(api.reconcileShare).not.toHaveBeenCalled();
  });

  it("accorpa le modifiche e conserva campi carta e focus durante il riepilogo automatico", async () => {
    const { api, individualApi } = ports();
    const baseline = await api.quote("group", { revision: 2, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(api.quote).mockClear();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    fireEvent.click(screen.getByRole("radio", { name: "Carta" }));
    await screen.findByLabelText("Dati carta sicuri");
    const notes = screen.getByRole("textbox", { name: "Note per l'ordine" });
    notes.focus();
    const before = vi.mocked(api.quote).mock.calls.length;
    let complete: ((value: typeof baseline) => void) | undefined;
    vi.mocked(api.quote).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    fireEvent.change(notes, { target: { value: "A" } });
    fireEvent.change(notes, { target: { value: "AB" } });
    fireEvent.change(notes, { target: { value: "ABC" } });
    await waitFor(() => expect(api.quote).toHaveBeenCalledTimes(before + 1));
    expect(vi.mocked(api.quote).mock.lastCall?.[1].fulfillment.notes).toBe("ABC");
    expect(stripe.unmount).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Dati carta sicuri")).toBeTruthy();
    expect(document.activeElement).toBe(notes);
    if (!complete) throw new Error("Aggiornamento automatico non avviato");
    complete(baseline);
    await screen.findByLabelText("Riepilogo da confermare");
    expect(document.activeElement).toBe(notes);
    expect(stripe.unmount).not.toHaveBeenCalled();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("scarta una risposta del riepilogo precedente alle ultime scelte del gruppo", async () => {
    const { api, individualApi } = ports();
    const baseline = await api.quote("group", { revision: 2, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(api.quote).mockClear();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    const notes = screen.getByRole("textbox", { name: "Note per l'ordine" });
    let oldResponse: ((value: typeof baseline) => void) | undefined;
    vi.mocked(api.quote).mockImplementationOnce(() => new Promise(resolve => { oldResponse = resolve; }));
    const before = vi.mocked(api.quote).mock.calls.length;
    fireEvent.change(notes, { target: { value: "Prima scelta" } });
    await waitFor(() => expect(api.quote).toHaveBeenCalledTimes(before + 1));
    vi.mocked(api.quote).mockResolvedValue({ ...baseline, quote: { ...baseline.quote, fingerprint: "latest", totalCents: 1900 }, remainingCents: 1100 });
    fireEvent.change(notes, { target: { value: "Ultima scelta" } });
    await waitFor(() => expect(api.quote).toHaveBeenCalledTimes(before + 2));
    const summary = await screen.findByLabelText("Riepilogo da confermare");
    expect(within(summary).getAllByText(/19,00\s*€/).length).toBeGreaterThan(0);
    if (!oldResponse) throw new Error("Prima richiesta non avviata");
    await act(async () => {
      oldResponse?.({ ...baseline, quote: { ...baseline.quote, fingerprint: "stale", totalCents: 9900 }, remainingCents: 9100 });
    });
    expect(within(summary).queryByText(/99,00\s*€/)).toBeNull();
    expect(notes).toHaveProperty("value", "Ultima scelta");
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("il creatore ospite vede solo accesso senza verifica o invio del gruppo", async () => {
    const { api, individualApi } = ports();
    vi.mocked(individualApi.session).mockResolvedValue({ actor: null, superadmin: false, storeIds: [] });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    expect(await screen.findByRole("link", { name: "Accedi per confermare l’ordine" }))
      .toHaveProperty("href", expect.stringContaining("ritorno=%2Fordina%2Fcheckout"));
    expect(screen.queryByRole("button", { name: /Verifica totale gruppo|Conferma e (invia ordine|paga)/ })).toBeNull();
    expect(api.quote).not.toHaveBeenCalled();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("richiede riconferma se la fascia assegnata cambia anche a totale invariato", async () => {
    const { api, individualApi } = ports();
    const baseline = await api.quote("group", { revision: 2, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(api.quote).mockClear();
    vi.mocked(api.checkout).mockImplementation(() => new Promise(() => {}));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    const confirm = screen.getByRole("button", { name: "Conferma e invia ordine" });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    vi.mocked(api.quote).mockResolvedValue({ ...baseline, quote: { ...baseline.quote,
      slotId: "later-slot", slotStartsAt: "2030-11-05T19:30:00Z", fingerprint: "new-assigned-slot" } });
    fireEvent.click(confirm);
    await screen.findAllByText("Il riepilogo è cambiato. Controlla le scelte e conferma di nuovo.");
    expect(api.checkout).not.toHaveBeenCalled();
    expect(stripe.confirm).not.toHaveBeenCalled();
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    fireEvent.click(confirm);
    await waitFor(() => expect(api.checkout).toHaveBeenCalledWith("group", expect.objectContaining({ fingerprint: "new-assigned-slot" })));
    expect(api.checkout).toHaveBeenCalledTimes(1);
  });

  it("il controllo finale fallito non invia l’ordine e consente di riprovare", async () => {
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    const confirm = screen.getByRole("button", { name: "Conferma e invia ordine" });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    vi.mocked(api.quote).mockRejectedValueOnce({ code: "slot_unavailable" });
    fireEvent.click(confirm);
    await screen.findByText(/fascia.*disponibile/i);
    expect(api.checkout).not.toHaveBeenCalled();
    expect(stripe.confirm).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("textbox", { name: "Note per l'ordine" }), { target: { value: "Riprovo dopo la correzione" } });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("accorpa il doppio clic anche mentre è in corso il controllo finale", async () => {
    const { api, individualApi } = ports();
    const baseline = await api.quote("group", { revision: 2, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(api.quote).mockClear();
    vi.mocked(api.checkout).mockImplementation(() => new Promise(() => {}));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    const confirm = screen.getByRole("button", { name: "Conferma e invia ordine" });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    let complete: ((value: typeof baseline) => void) | undefined;
    vi.mocked(api.quote).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    const callsBefore = vi.mocked(api.quote).mock.calls.length;
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(api.quote).toHaveBeenCalledTimes(callsBefore + 1));
    expect(api.checkout).not.toHaveBeenCalled();
    if (!complete) throw new Error("Controllo finale non avviato");
    complete({ ...baseline, quote: { ...baseline.quote, fingerprint: "fresh-final-fingerprint" } });
    await waitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1));
    expect(api.checkout).toHaveBeenCalledWith("group", expect.objectContaining({ fingerprint: "fresh-final-fingerprint" }));
  });

  it.each(["gruppo", "catalogo"] as const)("rimuove lo stato di connessione al recupero del %s senza mostrare errori tecnici", async source => {
    const { api, individualApi } = ports();
    const reading = source === "gruppo" ? vi.mocked(api.read) : vi.mocked(individualApi.catalog);
    reading.mockRejectedValue(new TypeError("Failed to fetch"));
    const view = render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} initialGroup={initial} view="menu" />);
    const message = "Aggiornamenti interrotti. Riprovo automaticamente.";
    expect((await screen.findByText(message)).getAttribute("role")).toBe("status");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Failed to fetch")).toBeNull();
    if (source === "gruppo") vi.mocked(api.read).mockResolvedValue(initial);
    else vi.mocked(individualApi.catalog).mockResolvedValue(store);
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} initialGroup={initial} view="menu" refreshVersion={1} />);
    await waitFor(() => expect(screen.queryByText(message)).toBeNull());
    expect(await screen.findByRole("heading", { name: "Il menu" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    // A second interruption must also clear after recovery, without reloading the page.
    reading.mockRejectedValue(new TypeError("Failed to fetch"));
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} initialGroup={initial} view="menu" refreshVersion={2} />);
    await screen.findByText(message);
    if (source === "gruppo") vi.mocked(api.read).mockResolvedValue(initial);
    else vi.mocked(individualApi.catalog).mockResolvedValue(store);
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} initialGroup={initial} view="menu" refreshVersion={3} />);
    await waitFor(() => expect(screen.queryByText(message)).toBeNull());
  });

  it("riporta alla modalità anche il checkout gruppo fuori zona e rispetta movimento ridotto", async () => {
    const group: GroupSnapshot = { ...initial, fulfillment: { mode: "delivery", slotId: null, notes: "",
      address: { text: "Via Roma 10", latitude: 46, longitude: 10 } } };
    const { api, individualApi } = ports(group);
    vi.mocked(api.quote).mockRejectedValueOnce({ code: "outside_delivery_area" });
    const previous = HTMLElement.prototype.scrollIntoView;
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    try {
      render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("group", { name: "Modalità" })));
      expect(scroll).toHaveBeenCalledWith({ behavior: "instant", block: "start" });
      expect((screen.getByRole("radio", { name: "Consegna a domicilio" }) as HTMLInputElement).checked).toBe(true);
      fireEvent.click(screen.getByRole("radio", { name: "Ritiro in pizzeria" }));
      expect(screen.queryByText(/fuori dalla zona/)).toBeNull();
      await screen.findByRole("region", { name: "Riepilogo da confermare" });
      expect(vi.mocked(api.quote).mock.lastCall?.[1].fulfillment.mode).toBe("pickup");
    } finally { HTMLElement.prototype.scrollIntoView = previous; }
  });

  it.each([false, true])("il menu gruppo mostra la persona anche con account autenticato %s", async signedIn => {
    const { api, individualApi } = ports();
    if (!signedIn) vi.mocked(individualApi.session).mockResolvedValue({ actor: null, superadmin: false, storeIds: [] });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} initialGroup={initial} view="menu" />);
    await waitFor(() => expect(individualApi.catalog).toHaveBeenCalled());
    const link = await screen.findByRole("link", { name: signedIn ? "Apri profilo" : "Accedi" });
    expect(link.getAttribute("href")).toBe(signedIn ? "/ordina/profilo" : "/accesso?ritorno=%2Fordina%2Fcarrello");
    expect(link.querySelector("svg")).not.toBeNull();
    expect(screen.queryByText("Accedi", { exact: true })).toBeNull();
  });

  it("il recupero della connessione non cancella l'errore di un salvataggio fallito", async () => {
    const { api, individualApi } = ports();
    vi.mocked(api.replaceLines).mockRejectedValue(Object.assign(new Error("Forbidden"), { code: "forbidden" }));
    const view = render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    fireEvent.click(await screen.findByRole("button", { name: "Aumenta quantità Pizza di Alice" }));
    const failure = "Non puoi effettuare questa operazione. Controlla il link o la tua partecipazione.";
    await screen.findByText(failure);
    vi.mocked(api.read).mockRejectedValue(new TypeError("Failed to fetch"));
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" refreshVersion={1} />);
    const message = "Aggiornamenti interrotti. Riprovo automaticamente.";
    await screen.findByText(message);
    vi.mocked(api.read).mockResolvedValue(initial);
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" refreshVersion={2} />);
    await waitFor(() => expect(screen.queryByText(message)).toBeNull());
    expect(screen.getByRole("alert").textContent).toBe(failure);
    expect(screen.queryByText("Failed to fetch")).toBeNull();
  });

  it.each(["host", "participant"] as const)("rende esplicito il gruppo attivo nel menu per %s senza nome o azioni di creazione", async role => {
    const { api, individualApi } = ports({ ...initial, role });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="menu" />);
    expect(screen.queryByRole("navigation", { name: "Inizia a ordinare" })).toBeNull();
    const context = await screen.findByRole("region", { name: "Ordine di gruppo" });
    expect(within(context).getByRole("heading", { name: "Stai ordinando in gruppo" })).toBeTruthy();
    expect(within(context).getByText("Le tue scelte vanno nel carrello condiviso.")).toBeTruthy();
    expect(within(context).getByRole("link", { name: "Apri il gruppo" })).toHaveProperty("href", expect.stringContaining("/ordina/gruppo/group"));
    expect(screen.queryByText("Alice", { exact: true })).toBeNull();
    expect(screen.queryByRole("link", { name: "Sfoglia il menu" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Carrello individuale" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Il menu" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Passa all’ordine individuale" })).toBeNull();
    expect(within(context).getByText("Basilico Vivace")).toBeTruthy();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("chiede conferma per annullare il gruppo e conserva il contesto se il servizio fallisce", async () => {
    const { api, individualApi } = ports();
    const ended = vi.fn();
    const confirmation = vi.spyOn(window, "confirm").mockReturnValue(false);
    vi.mocked(api.cancel).mockRejectedValue(new Error("Connessione interrotta"));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" onGroupEnded={ended} />);
    const cancel = await screen.findByRole("button", { name: "Annulla il gruppo" });
    fireEvent.click(cancel);
    expect(api.cancel).not.toHaveBeenCalled();
    confirmation.mockReturnValue(true);
    fireEvent.click(cancel);
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Connessione interrotta");
    expect(api.cancel).toHaveBeenCalledWith("group", { revision: initial.revision, idempotencyKey: expect.any(String) });
    expect(ended).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Link invito")).toBeTruthy();
  });

  it("mostra l'identità account senza un comando per rinominarla", async () => {
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    await screen.findByText("Alice", { exact: true });
    expect(screen.queryByRole("button", { name: "Modifica nome" })).toBeNull();
    expect(api.rename).not.toHaveBeenCalled();
  });

  it("ritenta l'uscita dopo rimborso fallito con una nuova richiesta e la revisione corrente", async () => {
    let current: GroupSnapshot = { ...initial, role: "participant", participantId: "marco", participants: initial.participants.map(person => person.id === "marco" ? { ...person, payment: { id: "paid", participantId: "marco", status: "paid", amountCents: 800 } } : person) };
    const { api, individualApi } = ports(current); const ended = vi.fn();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(api.read).mockImplementation(async () => current);
    vi.mocked(api.leave).mockImplementationOnce(async () => {
      current = { ...current, revision: 3, exitStatus: "refund_pending" };
      return { activeId: current.id, groups: [current] };
    }).mockResolvedValueOnce({ activeId: null, groups: [] });
    const view = render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} initialGroup={current} onGroupEnded={ended} />);
    fireEvent.click(await screen.findByRole("button", { name: "Lascia il gruppo" }));
    await screen.findByText(/Rimborso in corso. Al termine/);
    current = { ...current, revision: 4, exitStatus: "refund_failed" };
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} initialGroup={current} onGroupEnded={ended} refreshVersion={1} />);
    fireEvent.click(await screen.findByRole("button", { name: "Ritenta rimborso e uscita" }));
    await screen.findByRole("heading", { name: "Hai lasciato il gruppo" });
    expect(vi.mocked(api.leave).mock.calls[1][1].revision).toBe(4);
    expect(vi.mocked(api.leave).mock.calls[1][1].idempotencyKey).not.toBe(vi.mocked(api.leave).mock.calls[0][1].idempotencyKey);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("una revisione cambiata richiede una nuova conferma e una nuova richiesta di annullamento", async () => {
    let current = initial; const { api, individualApi } = ports();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(api.read).mockImplementation(async () => current);
    vi.mocked(api.cancel).mockImplementationOnce(async () => { current = { ...initial, revision: 8 }; throw Object.assign(new Error("Gruppo cambiato"), { code: "revision_conflict" }); })
      .mockImplementationOnce(async () => ({ ...current, status: "cancelled" }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} initialGroup={initial} />);
    fireEvent.click(await screen.findByRole("button", { name: "Annulla il gruppo" }));
    await screen.findByRole("alert");
    const retry = screen.getByRole("button", { name: "Annulla il gruppo" });
    await waitFor(() => expect(retry).toHaveProperty("disabled", false));
    fireEvent.click(retry);
    await screen.findByText("Gruppo annullato. I rimborsi restano consultabili in questa pagina.");
    expect(vi.mocked(api.cancel).mock.calls[1][1].revision).toBe(8);
    expect(vi.mocked(api.cancel).mock.calls[1][1].idempotencyKey).not.toBe(vi.mocked(api.cancel).mock.calls[0][1].idempotencyKey);
    expect(window.confirm).toHaveBeenCalledTimes(2);
  });

  it("mostra subito la pagina richiesta con QR e link, senza form, menu o checkout", async () => {
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" />);
    await screen.findByRole("img", { name: "QR code per entrare nel gruppo" });
    expect(screen.getByRole("heading", { level: 1, name: "Ordine di gruppo" })).toBeTruthy();
    expect(screen.getByText("Pensa solo a cosa vuoi mangiare, mentre i tuoi amici scelgono.")).toBeTruthy();
    expect(screen.getByLabelText("Link invito")).toHaveProperty("value", expect.stringContaining("/ordina/gruppo/group#invito=invitation-secret"));
    expect(screen.queryByLabelText("Nome", { exact: true })).toBeNull();
    expect(screen.queryByText(/raccolta/i)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Il menu" })).toBeNull();
    expect(screen.queryByLabelText("Come paghi?")).toBeNull();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("espande le persone per leggere scelte e note senza editor nella pagina invito", async () => {
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" />);
    const participant = await screen.findByText("Marco");
    fireEvent.click(participant.closest("summary")!);
    const details = participant.closest("details");
    expect(details?.open).toBe(true);
    expect(within(details!).getByText("Senza sale")).toBeTruthy();
    expect(within(details!).queryByRole("textbox")).toBeNull();
    expect(within(details!).queryByRole("button")).toBeNull();
  });

  it("usa la condivisione nativa senza copiare il link", async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>(async () => {});
    const copy = vi.fn<(text: string) => Promise<void>>(async () => {});
    vi.stubGlobal("navigator", { share, clipboard: { writeText: copy } });
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" />);
    fireEvent.click(await screen.findByRole("button", { name: "Condividi link" }));
    await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({ title: "Ordine di gruppo", url: expect.stringContaining("#invito=invitation-secret") })));
    expect(copy).not.toHaveBeenCalled();
  });

  it("copia il link quando la condivisione nativa non è disponibile", async () => {
    const copy = vi.fn<(text: string) => Promise<void>>(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText: copy } });
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" />);
    fireEvent.click(await screen.findByRole("button", { name: "Condividi link" }));
    await screen.findByText("Link copiato");
    expect(copy).toHaveBeenCalledWith(expect.stringContaining("#invito=invitation-secret"));
  });

  it("permette al creatore di modificare interamente una scelta altrui non pagata", async () => {
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    fireEvent.click((await screen.findByText("Marco")).closest("summary")!);
    const person = within(screen.getByLabelText("Marco"));
    expect(person.getByRole("button", { name: "Modifica Pizza" })).toBeTruthy();
    const note = person.getByRole("textbox");
    fireEvent.change(note, { target: { value: "Con basilico" } }); fireEvent.blur(note);
    await waitFor(() => expect(api.replaceLines).toHaveBeenCalledWith("group", { participantId: "marco", revision: 2, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "Con basilico" }] }));
  });

  it("non offre modifiche alle scelte altrui per un partecipante", async () => {
    const { api, individualApi } = ports({ ...initial, role: "participant" });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    fireEvent.click((await screen.findByText("Marco")).closest("summary")!);
    const person = within(screen.getByLabelText("Marco"));
    expect(person.queryByRole("textbox")).toBeNull(); expect(person.queryByRole("button")).toBeNull();
  });

  it("conserva le note locali durante un aggiornamento push e salva con la revisione più recente", async () => {
    const { api, individualApi } = ports();
    const view = render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    const note = await screen.findByLabelText("Note per Pizza di Alice");
    fireEvent.change(note, { target: { value: "Appena scritta" } });
    vi.mocked(api.read).mockResolvedValue({ ...initial, revision: 7, participants: initial.participants.map(person => person.id === "alice" ? { ...person, lines: person.lines.map(line => ({ ...line, notes: "Altro dispositivo" })) } : person) });
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" refreshVersion={1} />);
    await waitFor(() => expect(vi.mocked(api.read).mock.calls.length).toBeGreaterThan(1));
    expect(note).toHaveProperty("value", "Appena scritta");
    fireEvent.blur(note);
    await waitFor(() => expect(api.replaceLines).toHaveBeenCalledWith("group", expect.objectContaining({ revision: 7, participantId: "alice", lines: [expect.objectContaining({ notes: "Appena scritta" })] })));
  });

  it("blocca le quote pagate e mostra lo snapshot anche se il prodotto è stato rinominato", async () => {
    const paid: GroupSnapshot = { ...initial, participants: [{ ...initial.participants[0], payment: { id: "share", participantId: "alice", amountCents: 700, status: "paid", canRefund: true },
      quotedLines: [{ productId: "pizza", name: "Pizza storica", quantity: 1, unitCents: 700, optionIds: [], notes: "" }] }, initial.participants[1]] };
    const { api, individualApi } = ports(paid);
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    const own = await screen.findByLabelText("Le mie scelte");
    expect(within(own).getByText("1 × Pizza storica")).toBeTruthy();
    expect(within(own).queryByRole("button", { name: "Modifica Pizza" })).toBeNull();
    expect(within(own).queryByLabelText("Note per Pizza di Alice")).toBeNull();
    fireEvent.click(within(own).getByRole("button", { name: "Rimborsa la mia quota" }));
    expect(api.refundShare).not.toHaveBeenCalled();
    const confirmation = screen.getByRole("dialog", { name: "Conferma rimborso" });
    expect(within(confirmation).getByText(/7,00/)).toBeTruthy();
    fireEvent.click(within(confirmation).getByRole("button", { name: "Annulla" }));
    expect(api.refundShare).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Conferma rimborso" })).toBeNull();
    fireEvent.click(within(own).getByRole("button", { name: "Rimborsa la mia quota" }));
    fireEvent(screen.getByRole("dialog", { name: "Conferma rimborso" }), new Event("cancel", { bubbles: true, cancelable: true }));
    expect(api.refundShare).not.toHaveBeenCalled();
    fireEvent.click(within(own).getByRole("button", { name: "Rimborsa la mia quota" }));
    fireEvent.click(screen.getByRole("button", { name: "Conferma rimborso" }));
    await waitFor(() => expect(api.refundShare).toHaveBeenCalledWith("group", expect.objectContaining({ paymentId: "share" })));
    expect(api.refundShare).toHaveBeenCalledTimes(1);
    expect(api.replaceLines).not.toHaveBeenCalled();
  });

  it("invalida la conferma del rimborso quando cambia la revisione del gruppo", async () => {
    const paid: GroupSnapshot = { ...initial, payments: [{ id: "share", participantId: "previous", amountCents: 700, status: "paid", canRefund: true, own: true }] };
    const { api, individualApi } = ports(paid);
    const view = render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="share" />);
    fireEvent.click(await screen.findByRole("button", { name: "Rimborsa la mia quota" }));
    expect(screen.getByRole("dialog", { name: "Conferma rimborso" })).toBeTruthy();
    vi.mocked(api.read).mockResolvedValue({ ...paid, revision: paid.revision + 1 });
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="share" refreshVersion={1} />);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Conferma rimborso" })).toBeNull());
    expect(api.refundShare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Rimborsa la mia quota" }));
    fireEvent.click(screen.getByRole("button", { name: "Conferma rimborso" }));
    await waitFor(() => expect(api.refundShare).toHaveBeenCalledTimes(1));
  });

  it("richiede l’accesso per pagare ma lascia comporre all’ospite", async () => {
    const { api, individualApi } = ports();
    vi.mocked(individualApi.session).mockResolvedValue({ actor: null, superadmin: false, storeIds: [] });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    expect(await screen.findByRole("link", { name: "Accedi per pagare la tua quota" })).toHaveProperty("href", expect.stringContaining("ritorno="));
    expect(screen.getByRole("button", { name: "Aumenta quantità Pizza di Alice" })).toBeTruthy();
    expect(api.payShare).not.toHaveBeenCalled();
  });

  it("recupera una sessione temporaneamente indisponibile senza fingere un ospite o perdere il gruppo", async () => {
    const { api, individualApi } = ports();
    vi.mocked(individualApi.session).mockRejectedValueOnce(Object.assign(new Error("Sessione temporaneamente indisponibile"), { code: "service_unavailable" }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    const retry = await screen.findByRole("button", { name: "Riprova accesso" });
    expect(screen.queryByRole("link", { name: "Accedi per confermare l’ordine" })).toBeNull();
    expect(api.checkout).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await screen.findByText(/3331234567/);
    expect(individualApi.session).toHaveBeenCalledTimes(2);
    await screen.findByLabelText("Riepilogo da confermare");
    expect(api.quote).toHaveBeenCalledWith("group", expect.objectContaining({ revision: 2 }));
    expect(api.replaceLines).not.toHaveBeenCalled();
    expect(api.create).not.toHaveBeenCalled();
  });

  it("non addebita un prezzo aumentato senza una seconda conferma esplicita", async () => {
    const invited: GroupSnapshot = { ...initial, role: "participant" };
    const { api, individualApi } = ports(invited);
    vi.mocked(api.payShare).mockResolvedValue({ group: invited, payment: { id: "share", participantId: "alice", amountCents: 950, status: "requires_action" }, clientSecret: "price-changed-secret" });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    fireEvent.click(await screen.findByRole("button", { name: "Paga la mia quota" }));
    fireEvent.click(await screen.findByRole("button", { name: "Conferma pagamento quota" }));
    await within(screen.getByRole("complementary")).findByText(/Il prezzo aggiornato della tua quota/);
    expect(stripe.confirm).not.toHaveBeenCalled();
    expect(within(screen.getByRole("complementary")).getAllByText(/9,50\s*€/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Conferma pagamento quota · 9,50/ }));
    await waitFor(() => expect(stripe.confirm).toHaveBeenCalledWith("price-changed-secret"));
  });

  it.each(["requires_action", "processing"] as const)("ritira la conferma del prezzo aggiornato quando la quota fallisce da %s", async status => {
    const invited: GroupSnapshot = { ...initial, role: "participant" };
    const { api, individualApi } = ports(invited);
    const payment = { id: "share", participantId: "alice", amountCents: 950, status };
    vi.mocked(api.payShare).mockResolvedValue({ group: invited, payment, ...(status === "requires_action" ? { clientSecret: "price-changed-secret" } : {}) });
    const view = render(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="group" view="cart" />);
    fireEvent.click(await screen.findByRole("button", { name: "Paga la mia quota" }));
    fireEvent.click(await screen.findByRole("button", { name: "Conferma pagamento quota" }));
    await screen.findAllByText(/Il prezzo aggiornato della tua quota/);
    vi.mocked(api.read).mockResolvedValue({ ...invited, revision: invited.revision + 1, payments: [{ ...payment, own: true, status: "failed" }] });
    view.rerender(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="group" view="cart" refreshVersion={1} />);
    await waitFor(() => expect(screen.queryAllByText(/Il prezzo aggiornato della tua quota/)).toHaveLength(0));
    expect(stripe.confirm).not.toHaveBeenCalled();
  });

  it("riconcilia senza riusare il segreto se la quota aggiornata è già in verifica in un’altra scheda", async () => {
    const invited: GroupSnapshot = { ...initial, role: "participant" };
    const { api, individualApi } = ports(invited);
    const payment = { id: "share", participantId: "alice", amountCents: 950, status: "requires_action" as const };
    vi.mocked(api.payShare).mockResolvedValue({ group: invited, payment, clientSecret: "old-secret" });
    const view = render(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="group" view="cart" />);
    fireEvent.click(await screen.findByRole("button", { name: "Paga la mia quota" }));
    fireEvent.click(await screen.findByRole("button", { name: "Conferma pagamento quota" }));
    await screen.findAllByText(/Il prezzo aggiornato della tua quota/);
    vi.mocked(api.read).mockResolvedValue({ ...invited, revision: invited.revision + 1, payments: [{ ...payment, own: true, status: "processing" }] });
    view.rerender(<PersistentGroupScreen api={api} individualApi={individualApi} groupId="group" view="cart" refreshVersion={1} />);
    await screen.findAllByText("Pagamento in verifica");
    fireEvent.click(screen.getByRole("button", { name: /Conferma pagamento quota · 9,50/ }));
    await waitFor(() => expect(api.reconcileShare).toHaveBeenCalledWith("group", "share"));
    expect(stripe.confirm).not.toHaveBeenCalled();
  });

  it("paga la quota confermata e riconcilia l’esito attraverso il servizio", async () => {
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    fireEvent.click(await screen.findByRole("button", { name: "Paga la mia quota" }));
    fireEvent.click(await screen.findByRole("button", { name: "Conferma pagamento quota" }));
    await waitFor(() => expect(api.reconcileShare).toHaveBeenCalledWith("group", "share"));
    expect(stripe.confirm).toHaveBeenCalledWith("transient-only");
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("mantiene gli Elements montati mentre la conferma carta o 3DS è in corso", async () => {
    const { api, individualApi } = ports();
    const payment = { id: "share", participantId: "alice", amountCents: 800, status: "requires_action" as const };
    const processing = { ...initial, participants: initial.participants.map(person => person.id === "alice" ? { ...person, payment } : person) };
    vi.mocked(api.payShare).mockResolvedValue({ group: processing, payment, clientSecret: "3ds-secret" });
    let finish = () => {};
    stripe.confirm.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    fireEvent.click(await screen.findByRole("button", { name: "Paga la mia quota" }));
    fireEvent.click(await screen.findByRole("button", { name: "Conferma pagamento quota" }));
    await waitFor(() => expect(stripe.confirm).toHaveBeenCalledWith("3ds-secret"));
    expect(stripe.unmount).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Conferma pagamento quota" })).toHaveProperty("disabled", true);
    finish();
    await waitFor(() => expect(api.reconcileShare).toHaveBeenCalledWith("group", "share"));
  });

  it("mostra il residuo del creatore distinto dal totale e dagli anticipi", async () => {
    const { api, individualApi } = ports({ ...initial, status: "closed" });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    const summary = await screen.findByLabelText("Riepilogo da confermare");
    expect(within(summary).getByText("Quote già pagate:")).toBeTruthy();
    expect(within(summary).getByText("Da pagare")).toBeTruthy();
    expect(within(summary).getAllByText("8,00 €")).toHaveLength(2);
    expect(within(summary).getAllByText("16,00 €").length).toBeGreaterThan(0);
  });

  it("mantiene gli Elements e blocca nuovi invii durante il 3DS del checkout finale", async () => {
    const { api, individualApi } = ports();
    const quoted = await api.quote("group", { revision: 2, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(api.quote).mockClear();
    const order: IndividualOrder = { id: "group-order", storeId: "store", customerId: "alice",
      cart: { storeId: "store", mode: "pickup", slotId: "slot", notes: "", lines: initial.participants.flatMap(person => person.lines) },
      quote: quoted.quote, contact: { name: "Alice", email: "alice@example.test", phone: "3331234567" },
      status: "pending_payment", payment: "requires_action", method: "card", notes: "",
      createdAt: "2030-11-05T18:00:00Z", submittedAt: null, acceptanceDeadline: null,
      reservationExpiresAt: null, reservationReleased: false, unavailableProductIds: [], providerIntentId: "pi-group",
      refundId: null, refundAttempt: 0, revision: 1 };
    vi.mocked(api.checkout).mockResolvedValue({ order, clientSecret: "group-3ds-secret" });
    const paid = { order: { ...order, status: "awaiting_acceptance" as const, payment: "paid" as const } };
    vi.mocked(api.recover).mockResolvedValue(paid);
    const reconcile = vi.spyOn(individualApi, "reconcile").mockResolvedValue(paid);
    const individualCheckout = vi.spyOn(individualApi, "checkout");
    let finish = () => {};
    stripe.confirm.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    await screen.findByText(/3331234567/);
    fireEvent.click(screen.getByRole("radio", { name: "Carta" }));
    const confirm = screen.getByRole("button", { name: /Conferma e (invia ordine|paga)/ });
    fireEvent.click(confirm);
    await waitFor(() => expect(stripe.confirm).toHaveBeenCalledWith("group-3ds-secret"));
    expect(stripe.unmount).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Dati carta sicuri")).toBeTruthy();
    expect(confirm).toHaveProperty("disabled", true);
    fireEvent.click(confirm);
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(individualCheckout).not.toHaveBeenCalled();
    finish();
    await waitFor(() => expect(vi.mocked(api.recover).mock.calls.length + reconcile.mock.calls.length).toBeGreaterThan(0));
    expect(api.checkout).toHaveBeenCalledTimes(1);
  });

  it("apre il checkout senza chiudere le scelte degli amici", async () => {
    const { api, individualApi } = ports(initial);
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByText(/3331234567/);
    await screen.findByLabelText("Riepilogo da confermare");
    expect(api.close).not.toHaveBeenCalled();
    expect(api.quote).toHaveBeenCalledWith("group", expect.objectContaining({ revision: 2 }));
  });

  it("invalida il totale quando il push segnala una revisione nuova", async () => {
    const closed = { ...initial, status: "closed" as const };
    const { api, individualApi } = ports(closed);
    const view = render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    vi.mocked(api.read).mockResolvedValue({ ...closed, revision: 8 });
    const refreshed = await api.quote("group", { revision: 2, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(api.quote).mockResolvedValue({ ...refreshed, revision: 8 });
    view.rerender(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" refreshVersion={1} />);
    await waitFor(() => expect(api.quote).toHaveBeenLastCalledWith("group", expect.objectContaining({ revision: 8 })));
    await screen.findByLabelText("Riepilogo da confermare");
    expect(screen.queryByRole("button", { name: /Verifica totale gruppo/ })).toBeNull();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("recupera il tentativo server senza avviare un nuovo checkout", async () => {
    const { api, individualApi } = ports({ ...initial, status: "closed", checkoutPending: true });
    vi.mocked(api.recover).mockRejectedValue(Object.assign(new Error("Pagamento in verifica"), { code: "payment_unresolved" }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    fireEvent.click(await screen.findByRole("button", { name: "Recupera tentativo gruppo" }));
    await waitFor(() => expect(api.recover).toHaveBeenCalledWith("group"));
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("richiede accesso al creatore ospite prima di recuperare un checkout già pendente", async () => {
    const { api, individualApi } = ports({ ...initial, checkoutPending: true });
    vi.mocked(individualApi.session).mockResolvedValue({ actor: null, superadmin: false, storeIds: [] });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    const access = await screen.findByRole("link", { name: "Accedi per confermare l’ordine" });
    expect(access).toHaveProperty("href", expect.stringContaining("ritorno=%2Fordina%2Fcheckout"));
    expect(within(screen.getByRole("complementary")).getByRole("link", { name: "Accedi per confermare l’ordine" })).toBe(access);
    expect(screen.queryByRole("button", { name: "Recupera tentativo gruppo" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Conferma e (invia ordine|paga)/ })).toBeNull();
    expect(api.checkout).not.toHaveBeenCalled();
    expect(api.recover).not.toHaveBeenCalled();
    expect(api.quote).not.toHaveBeenCalled();
  });

  it("conserva il tentativo pendente quando la sessione fallisce e lo recupera dopo Riprova accesso", async () => {
    const { api, individualApi } = ports({ ...initial, checkoutPending: true });
    vi.mocked(individualApi.session).mockRejectedValueOnce(new Error("Sessione temporaneamente indisponibile"));
    vi.mocked(api.recover).mockRejectedValue(Object.assign(new Error("Pagamento in verifica"), { code: "payment_unresolved" }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    const retry = await screen.findByRole("button", { name: "Riprova accesso" });
    expect(screen.queryByRole("link", { name: "Accedi per confermare l’ordine" })).toBeNull();
    const prematureRecovery = screen.queryByRole("button", { name: "Recupera tentativo gruppo" });
    expect(prematureRecovery === null || (prematureRecovery instanceof HTMLButtonElement && prematureRecovery.disabled)).toBe(true);
    expect(api.recover).not.toHaveBeenCalled();
    fireEvent.click(retry);
    fireEvent.click(await screen.findByRole("button", { name: "Recupera tentativo gruppo" }));
    await waitFor(() => expect(api.recover).toHaveBeenCalledWith("group"));
    expect(individualApi.session).toHaveBeenCalledTimes(2);
    expect(api.checkout).not.toHaveBeenCalled();
    expect(api.quote).not.toHaveBeenCalled();
  });

  it("attende la sessione prima di proporre accesso o recupero per un checkout pendente", async () => {
    const pending: GroupSnapshot = { ...initial, checkoutPending: true };
    const { api, individualApi } = ports(pending);
    let finish: (() => void) | undefined;
    vi.mocked(individualApi.session).mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ actor: null, superadmin: false, storeIds: [] });
    }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" initialGroup={pending} view="checkout" />);
    await waitFor(() => expect(individualApi.session).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("link", { name: "Accedi per confermare l’ordine" })).toBeNull();
    const prematureRecovery = screen.queryByRole("button", { name: "Recupera tentativo gruppo" });
    expect(prematureRecovery === null || (prematureRecovery instanceof HTMLButtonElement && prematureRecovery.disabled)).toBe(true);
    expect(api.checkout).not.toHaveBeenCalled();
    expect(api.recover).not.toHaveBeenCalled();
    if (!finish) throw new Error("Lettura sessione non avviata");
    finish();
    await screen.findByRole("link", { name: "Accedi per confermare l’ordine" });
    expect(api.checkout).not.toHaveBeenCalled();
    expect(api.recover).not.toHaveBeenCalled();
  });

  it("conferma un gruppo già pagato anche con garanzia scaduta e senza una nuova chiamata Stripe", async () => {
    const paid: GroupSnapshot = { ...initial, status: "closed",
      prices: { revision: "scaduto", expiresAt: new Date(Date.now() - 60_000).toISOString(), canExtend: false, reviewRequired: false, changes: [], catalog: store },
      participants: initial.participants.map(person => ({ ...person,
        payment: { id: `paid-${person.id}`, participantId: person.id, amountCents: 800, status: "paid" }
      })) };
    const { api, individualApi } = ports(paid);
    vi.mocked(api.quote).mockResolvedValue({ revision: 2, prepaidCents: 1600, remainingCents: 0,
      quote: { fingerprint: "all-paid", subtotalCents: 1600, deliveryCents: 0, totalCents: 1600, slotId: "slot", slotStartsAt: store.slots[0].startsAt, lines: [] } });
    let finish: (() => void) | undefined;
    vi.mocked(api.checkout).mockImplementationOnce(() => new Promise((_resolve, reject) => {
      finish = () => reject(new Error("esito simulato"));
    }));
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    expect(screen.queryByRole("region", { name: "Verifica del carrello" })).toBeNull();
    await screen.findByText(/3331234567/);
    fireEvent.click(screen.getByRole("radio", { name: "Carta" }));
    const confirm = screen.getByRole("button", { name: /Conferma e (invia ordine|paga)/ });
    fireEvent.click(confirm);
    await waitFor(() => expect(api.checkout).toHaveBeenCalledWith("group", expect.objectContaining({ method: "card", fingerprint: "all-paid" })));
    expect(screen.queryByLabelText("Dati carta sicuri")).toBeNull();
    expect(confirm).toHaveProperty("disabled", true);
    fireEvent.click(confirm);
    expect(api.checkout).toHaveBeenCalledTimes(1);
    expect(stripe.confirm).not.toHaveBeenCalled();
    if (!finish) throw new Error("Conferma ordine non avviata");
    finish();
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "esito simulato");
    expect(screen.queryByLabelText("Dati carta sicuri")).toBeNull();
    expect(stripe.confirm).not.toHaveBeenCalled();
  });
  it("offre il checkout nel riepilogo fisso del creatore senza richiedere un anticipo", async () => {
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    const dock = await screen.findByRole("complementary");
    expect(within(dock).getByRole("link", { name: "Vai al checkout →" })).toHaveProperty("href", expect.stringContaining("/ordina/checkout"));
    expect(within(dock).getAllByText(/16,00\s*€/).length).toBeGreaterThan(0);
    expect(within(dock).getAllByText(/stimat/i).length).toBeGreaterThan(0);
    expect(within(dock).queryByRole("button", { name: "Paga la mia quota" })).toBeNull();
    expect(screen.getByRole("button", { name: "Paga la mia quota" })).toBeTruthy();
    expect(api.payShare).not.toHaveBeenCalled();
    expect(api.quote).not.toHaveBeenCalled();
  });

  it("mantiene il checkout del creatore anche quando tutte le quote sono pagate", async () => {
    const paid: GroupSnapshot = { ...initial, participants: initial.participants.map(person => ({ ...person,
      payment: { id: `share-${person.id}`, participantId: person.id, amountCents: 800, status: "paid" },
      quotedLines: [{ productId: "pizza", name: "Pizza", quantity: 1, unitCents: 800, optionIds: [], notes: "" }]
    })) };
    const { api, individualApi } = ports(paid);
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    const dock = await screen.findByRole("complementary");
    expect(within(dock).getByRole("link", { name: "Vai al checkout →" })).toBeTruthy();
    expect(within(dock).getAllByText(/0,00\s*€/).length).toBeGreaterThan(0);
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("riserva il riepilogo fisso dell’invitato alla propria quota senza checkout finale", async () => {
    const { api, individualApi } = ports({ ...initial, role: "participant" });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    const dock = await screen.findByRole("complementary");
    expect(within(dock).getByRole("button", { name: "Paga la mia quota" })).toBeTruthy();
    expect(within(dock).getAllByText(/8,00\s*€/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Vai al checkout →" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Conferma e (invia ordine|paga)/ })).toBeNull();
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("espone modalità e pagamento con radio visibili e selezione esclusiva", async () => {
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    const pickup = await screen.findByRole("radio", { name: "Ritiro in pizzeria" });
    const delivery = screen.getByRole("radio", { name: "Consegna a domicilio" });
    expect(pickup).toHaveProperty("checked", true);
    fireEvent.click(delivery);
    expect(delivery).toHaveProperty("checked", true);
    expect(pickup).toHaveProperty("checked", false);
    const confirm = within(screen.getByRole("complementary")).getByRole("button", { name: /Conferma e (invia ordine|paga)/ });
    expect(confirm).toHaveProperty("disabled", true);
    fireEvent.click(pickup);
    const cash = screen.getByRole("radio", { name: "Contanti al ritiro o alla consegna" });
    const card = screen.getByRole("radio", { name: "Carta" });
    fireEvent.click(card);
    expect(card).toHaveProperty("checked", true);
    expect(cash).toHaveProperty("checked", false);
    fireEvent.click(cash);
    expect(cash).toHaveProperty("checked", true);
    expect(card).toHaveProperty("checked", false);
    expect(api.checkout).not.toHaveBeenCalled();
  });

  it("aggiorna il totale senza spostare il focus e spiega il telefono necessario prima di confermare", async () => {
    const { api, individualApi } = ports();
    render(<PersistentGroupScreen contactApi={{ ...savedCustomerContact, get: async () => ({ phone: "" }) }} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    const summary = await screen.findByRole("region", { name: "Riepilogo da confermare" });
    expect(document.activeElement).not.toBe(summary);
    const dock = screen.getByRole("complementary");
    const confirm = within(dock).getByRole("button", { name: /Conferma e (invia ordine|paga)/ });
    expect(confirm).toHaveProperty("disabled", true);
    expect(within(dock).getAllByText(/telefono/i).some(node => /inserisci|necessario|richiesto|completa/i.test(node.textContent ?? ""))).toBe(true);
    fireEvent.click(confirm);
    expect(api.checkout).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Telefono per l'ordine" }).getAttribute("href"))
      .toBe("/accesso/telefono?ritorno=%2Fordina%2Fcheckout%3Fsede%3Dstore");
    expect(screen.queryByRole("textbox", { name: /Telefono/ })).toBeNull();
  });

  it("blocca l’anticipo carta sotto cinquanta centesimi", async () => {
    const { api, individualApi } = ports({ ...initial, role: "participant" });
    vi.mocked(individualApi.catalog).mockResolvedValue({ ...store, products: [{ ...store.products[0], priceCents: 30 }] });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    const dock = await screen.findByRole("complementary");
    const pay = within(dock).queryByRole("button", { name: "Paga la mia quota" });
    expect(pay === null || (pay instanceof HTMLButtonElement && pay.disabled)).toBe(true);
    expect(within(dock).getAllByText(/0,50|50 centesimi/).length).toBeGreaterThan(0);
    expect(api.payShare).not.toHaveBeenCalled();
  });

  it("richiede contanti per il residuo confermato di trenta centesimi", async () => {
    const { api, individualApi } = ports();
    const quoted = await api.quote("group", { revision: 2, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(api.quote).mockClear().mockResolvedValue({ ...quoted, prepaidCents: 1570, remainingCents: 30 });
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" />);
    await screen.findByLabelText("Riepilogo da confermare");
    await screen.findByText(/3331234567/);
    fireEvent.click(screen.getByRole("radio", { name: "Carta" }));
    const confirm = within(screen.getByRole("complementary")).getByRole("button", { name: /Conferma e (invia ordine|paga)/ });
    expect(confirm).toHaveProperty("disabled", true);
    expect(within(screen.getByRole("complementary")).getAllByText(/contanti/i).length).toBeGreaterThan(0);
    fireEvent.click(confirm);
    expect(api.checkout).not.toHaveBeenCalled();
    expect(stripe.confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Contanti al ritiro o alla consegna" }));
    expect(confirm).toHaveProperty("disabled", false);
  });

  it("limita la quantità a cento e rimuove la riga portandola a zero", async () => {
    const capped = { ...initial, participants: initial.participants.map(person => person.id === "alice" ? {
      ...person, lines: [{ ...person.lines[0], quantity: 100 }]
    } : person) };
    const { api, individualApi } = ports(capped);
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" />);
    const increase = await screen.findByRole("button", { name: "Aumenta quantità Pizza di Alice" });
    expect(increase).toHaveProperty("disabled", true);
    fireEvent.click(increase);
    expect(api.replaceLines).not.toHaveBeenCalled();
    cleanup();
    const fresh = ports(initial);
    render(<PersistentGroupScreen contactApi={savedCustomerContact} api={fresh.api} individualApi={fresh.individualApi} groupId="group" view="cart" />);
    fireEvent.click(await screen.findByRole("button", { name: "Diminuisci quantità Pizza di Alice" }));
    await waitFor(() => expect(fresh.api.replaceLines).toHaveBeenCalledWith("group", expect.objectContaining({ participantId: "alice", lines: [] })));
  });
});

describe("group browser HTTP adapter", () => {
  it("usa solo cookie same-origin no-store per contesto, pagamenti e rimborsi", async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(initial), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetcher);
    const writes = vi.spyOn(Storage.prototype, "setItem");
    const api = createGroupOrderingApi();
    await api.context("store"); await api.leave("group", { revision: 2, idempotencyKey: "leave" });
    await api.join("group", { inviteToken: "invitation-secret", lines: [] });
    await api.payShare("group", { revision: 2, idempotencyKey: "pay" });
    await api.reconcileShare("group", "payment/id"); await api.refundShare("group", { paymentId: "payment/id", idempotencyKey: "refund" });
    for (const call of fetcher.mock.calls) expect(call[1]).toMatchObject({ credentials: "same-origin", cache: "no-store" });
    expect(writes).not.toHaveBeenCalled();
    expect(fetcher.mock.calls[0][0]).toContain("/groups/context?storeId=store");
    expect(fetcher.mock.calls[4][0]).toContain("/payments/payment%2Fid/reconcile");
  });

  it("propaga errori strutturati senza dichiarare successo", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "forbidden", message: "Non autorizzato" }), { status: 403 })));
    await expect(createGroupOrderingApi().refundShare("group", { paymentId: "other", idempotencyKey: "refund" })).rejects.toMatchObject({ code: "forbidden" });
  });
});

function closedScreenResult<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>(done => { resolve = done; });
  return { promise, resolve };
}

describe("conferma gruppo già avviata durante recupero contesto", () => {
  it.each([false, true])("prosegue il clic originale con una sola scrittura con recupero concluso prima del preventivo=%s", async recoveredBeforeQuote => {
    localStorage.clear(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { api, individualApi } = ports();
    const baseline = await api.quote("group", { revision: 2, fulfillment: { mode: "pickup", slotId: null, notes: "" } });
    vi.mocked(api.quote).mockClear();
    vi.mocked(api.checkout).mockReturnValue(new Promise<IndividualCheckoutResult>(() => {}));
    const view = render(<PersistentGroupScreen api={api} individualApi={individualApi} contactApi={savedCustomerContact} groupId="group" view="checkout" contextReady={true} />);
    await screen.findByLabelText("Riepilogo da confermare"); await screen.findByText(/3331234567/);
    const confirm = screen.getByRole("button", { name: "Conferma e invia ordine" });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false));
    const finalQuote = closedScreenResult<typeof baseline>(); vi.mocked(api.quote).mockReturnValueOnce(finalQuote.promise);
    const quotesBeforeClick = vi.mocked(api.quote).mock.calls.length; fireEvent.click(confirm);
    await waitFor(() => expect(api.quote).toHaveBeenCalledTimes(quotesBeforeClick + 1)); expect(api.checkout).not.toHaveBeenCalled();
    view.rerender(<PersistentGroupScreen api={api} individualApi={individualApi} contactApi={savedCustomerContact} groupId="group" view="checkout" contextReady={false} />);
    expect(confirm).toHaveProperty("disabled", true);
    if (recoveredBeforeQuote) {
      view.rerender(<PersistentGroupScreen api={api} individualApi={individualApi} contactApi={savedCustomerContact} groupId="group" view="checkout" contextReady={true} />);
    }
    await act(async () => { finalQuote.resolve({ ...baseline, quote: { ...baseline.quote, fingerprint: "same-details-final-fingerprint" } }); await finalQuote.promise; });
    await waitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1));
    expect(api.checkout).toHaveBeenCalledWith("group", { revision: 2, fingerprint: "same-details-final-fingerprint", fulfillment: { mode: "pickup", slotId: null, notes: "" }, phone: "3331234567", method: "cash", idempotencyKey: expect.any(String) });
    expect(api.quote).toHaveBeenCalledTimes(quotesBeforeClick + 1); expect(stripe.confirm).not.toHaveBeenCalled();
  });
});

describe("preventivo verificato durante refresh equivalente gruppo", () => {
  it("mantiene il residuo verificato al recupero del contesto e lo ritira con retry dopo errore della nuova quote", async () => {
    localStorage.clear(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { api, individualApi } = ports();
    const view = render(<PersistentGroupScreen api={api} individualApi={individualApi} contactApi={savedCustomerContact} groupId="group" view="checkout" contextReady={true} />);
    await screen.findByLabelText("Riepilogo da confermare"); await screen.findByText(/3331234567/);
    fireEvent.click(screen.getByRole("radio", { name: "Carta" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Conferma e paga.*8,00/ })).toHaveProperty("disabled", false));
    let rejectRefresh!: (reason: unknown) => void;
    const refreshing = new Promise<Awaited<ReturnType<GroupOrderingApi["quote"]>>>((_resolve, reject) => { rejectRefresh = reject; });
    vi.mocked(api.quote).mockReturnValue(refreshing); const calls = vi.mocked(api.quote).mock.calls.length;
    view.rerender(<PersistentGroupScreen api={api} individualApi={individualApi} contactApi={savedCustomerContact} groupId="group" view="checkout" contextReady={false} />);
    view.rerender(<PersistentGroupScreen api={api} individualApi={individualApi} contactApi={savedCustomerContact} groupId="group" view="checkout" contextReady={true} />);
    await waitFor(() => expect(vi.mocked(api.quote).mock.calls.length).toBeGreaterThan(calls));
    const labelWhilePending = screen.getByRole("button", { name: /Conferma e paga/ }).textContent;
    await act(async () => { rejectRefresh(Object.assign(new Error("Verifica temporaneamente indisponibile"), { code: "service_unavailable" })); await refreshing.catch(() => undefined); });
    expect(labelWhilePending).toMatch(/Conferma e paga.*8,00/);
    const confirm = screen.getByRole("button", { name: /Conferma e paga/ }); expect(confirm).toHaveProperty("disabled", true);
    expect(confirm.textContent).not.toMatch(/8,00/); expect(await screen.findByRole("button", { name: /Riprova/i })).toBeTruthy();
    expect(api.checkout).not.toHaveBeenCalled(); expect(stripe.confirm).not.toHaveBeenCalled();
  });
});

describe("risultati tardivi dopo uscita dalla schermata gruppo", () => {
  it("il checkout risolto con clientSecret dopo unmount non conferma, riconcilia o esegue callback", async () => {
    localStorage.clear(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { api, individualApi } = ports(); const ended = vi.fn();
    const pending = closedScreenResult<IndividualCheckoutResult>(); vi.mocked(api.checkout).mockReturnValue(pending.promise);
    const reconcile = vi.spyOn(individualApi, "reconcile");
    const view = render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="checkout" onGroupEnded={ended} />);
    await screen.findByLabelText("Riepilogo da confermare"); await screen.findByText(/3331234567/);
    fireEvent.click(screen.getByRole("radio", { name: "Carta" }));
    const confirm = screen.getByRole("button", { name: /Conferma e paga/ });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false)); fireEvent.click(confirm);
    await waitFor(() => expect(api.checkout).toHaveBeenCalledTimes(1)); view.unmount();
    const reads = vi.mocked(api.read).mock.calls.length; localStorage.setItem("pizzaos.group-active.store", "current-group");
    const order: IndividualOrder = { id: "late-group-order", storeId: "store", customerId: "alice",
      cart: { storeId: "store", mode: "pickup", slotId: "slot", notes: "", lines: initial.participants.flatMap(person => person.lines) },
      quote: { fingerprint: "server-quote", subtotalCents: 1600, deliveryCents: 0, totalCents: 1600, slotId: "slot", slotStartsAt: "2030-11-05T19:00:00Z", lines: [] },
      contact: { name: "Alice", email: "alice@example.test", phone: "3331234567" }, status: "pending_payment", payment: "requires_action", method: "card", notes: "",
      createdAt: "2030-11-05T18:00:00Z", submittedAt: null, acceptanceDeadline: null, reservationExpiresAt: null, reservationReleased: false,
      unavailableProductIds: [], providerIntentId: "pi-late-group", refundId: null, refundAttempt: 0, revision: 1 };
    await act(async () => { pending.resolve({ order, clientSecret: "late-group-secret" }); await pending.promise; });
    expect(stripe.confirm).not.toHaveBeenCalled(); expect(api.recover).not.toHaveBeenCalled(); expect(reconcile).not.toHaveBeenCalled(); expect(ended).not.toHaveBeenCalled();
    expect(api.read).toHaveBeenCalledTimes(reads); expect(api.checkout).toHaveBeenCalledTimes(1); expect(localStorage.getItem("pizzaos.group-active.store")).toBe("current-group");
  });

  it("payShare risolto con clientSecret dopo unmount non conferma, riconcilia o esegue callback", async () => {
    localStorage.clear(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const { api, individualApi } = ports(); const ended = vi.fn();
    const pending = closedScreenResult<Awaited<ReturnType<GroupOrderingApi["payShare"]>>>(); vi.mocked(api.payShare).mockReturnValue(pending.promise);
    const view = render(<PersistentGroupScreen contactApi={savedCustomerContact} api={api} individualApi={individualApi} groupId="group" view="cart" onGroupEnded={ended} />);
    fireEvent.click(await screen.findByRole("button", { name: "Paga la mia quota" }));
    const confirm = await screen.findByRole("button", { name: "Conferma pagamento quota" });
    await waitFor(() => expect(confirm).toHaveProperty("disabled", false)); fireEvent.click(confirm);
    await waitFor(() => expect(api.payShare).toHaveBeenCalledTimes(1)); view.unmount();
    const reads = vi.mocked(api.read).mock.calls.length; localStorage.setItem("pizzaos.group-active.store", "current-group");
    const payment = { id: "late-share", participantId: "alice", amountCents: 800, status: "requires_action" as const };
    const changed = { ...initial, revision: 3, participants: initial.participants.map(person => person.id === "alice" ? { ...person, payment } : person) };
    await act(async () => { pending.resolve({ group: changed, payment, clientSecret: "late-share-secret" }); await pending.promise; });
    expect(stripe.confirm).not.toHaveBeenCalled(); expect(api.reconcileShare).not.toHaveBeenCalled(); expect(api.recover).not.toHaveBeenCalled(); expect(ended).not.toHaveBeenCalled();
    expect(api.read).toHaveBeenCalledTimes(reads); expect(api.payShare).toHaveBeenCalledTimes(1); expect(localStorage.getItem("pizzaos.group-active.store")).toBe("current-group");
  });
});
