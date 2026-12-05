import { afterEach, describe, expect, it, vi } from "vitest";
import type { GroupOrderingApi, GroupSnapshot, IndividualApi, IndividualLine, IndividualProduct, IndividualStore, GroupSharePayment } from "@pizzaos/domain";
import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import { inspectGroupCart } from "../features/group-order/group-cart-readiness";
import { PersistentGroupScreen } from "../features/group-order/components/persistent-group-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/ordina/carrello", useSearchParams: () => new URLSearchParams() }));

afterEach(() => { cleanupDom(); vi.restoreAllMocks(); window.localStorage.clear(); });

function product(overrides: Partial<IndividualProduct> = {}): IndividualProduct {
  return { id: "pizza", name: "Pizza", description: "", priceCents: 800, available: true, productType: "pizza", allergens: [], ingredients: {},
    options: [
      { id: "dough:standard", name: "Standard", priceCents: 0, ingredients: {} },
      { id: "format:tonda", name: "Tonda", priceCents: 0, ingredients: {} }
    ], groups: [
      { id: "dough", name: "Impasto", kind: "dough", min: 1, max: 1, optionIds: ["dough:standard"] },
      { id: "format", name: "Formato", kind: "format", min: 1, max: 1, optionIds: ["format:tonda"] }
    ], ...overrides };
}
function store(products: IndividualProduct[] = [product()]): IndividualStore {
  return { id: "sede", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true, deliveryBands: [], ingredients: [
    { id: "old-tomato", name: "Datterini gialli", stock: null, extra: { enabled: false, dose: 1, priceCents: 100 } }
  ], products, slots: [] };
}
function line(overrides: Partial<IndividualLine> = {}): IndividualLine {
  return { productId: "pizza", quantity: 1, notes: "Ben cotta", optionIds: ["dough:standard", "format:tonda"], selections: [{ optionId: "dough:standard", quantity: 1 }, { optionId: "format:tonda", quantity: 1 }], ...overrides };
}
function invalidLine(): IndividualLine {
  const valid = line();
  return { ...valid, optionIds: [...valid.optionIds, "extra:inventory:old-tomato"], selections: [...valid.selections ?? [], { optionId: "extra:inventory:old-tomato", quantity: 1 }] };
}
function group(lines: IndividualLine[] = [line()]): GroupSnapshot {
  return { id: "gruppo", name: "Cena", storeId: "sede", status: "open", revision: 3, role: "host", participantId: "host", participants: [
    { id: "host", name: "Andrea", host: true, lines },
    { id: "guest", name: "Giulia", host: false, lines: [] }
  ] };
}
const textReasons = (snapshot: GroupSnapshot, catalog = store()) => inspectGroupCart(snapshot, catalog).issues.flatMap(issue => issue.reasons).join(" ");

describe("inspectGroupCart — contratto pubblico indipendente", () => {
  it("accetta le scelte valide anche senza informazioni allergeni complete", () => {
    expect(inspectGroupCart(group(), store())).toEqual({ pending: false, issues: [] });
  });
  it("identifica soltanto l’extra disabilitato con il nome ingrediente", () => {
    const result = inspectGroupCart(group([invalidLine()]), store());
    expect(result.pending).toBe(false);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({ participantId: "host", participantName: "Andrea", productId: "pizza", productName: "Pizza", lineIndex: 0 });
    expect(result.issues[0].reasons).toContain("Extra Datterini gialli non più disponibile");
    expect(result.issues[0].reasons.join(" ")).not.toMatch(/old-tomato|dough:standard|format:tonda|Standard|Tonda/);
  });
  it("non inventa un nome se una scelta rimossa non è più recuperabile", () => {
    const missing = line({ optionIds: ["dough:standard", "format:tonda", "secret-removed-option"], selections: [...line().selections ?? [], { optionId: "secret-removed-option", quantity: 1 }] });
    const reasons = textReasons(group([missing]));
    expect(reasons).toMatch(/non.*disponibil|disponibil.*non/i);
    expect(reasons).not.toContain("secret-removed-option");
  });
  it.each([
    ["prodotto assente", []],
    ["prodotto non disponibile", [product({ available: false })]],
    ["vendita singola disabilitata", [product({ standaloneAvailable: false })]],
    ["quantità oltre limite", [product({ maxAvailable: 0 })]]
  ] as const)("segnala %s", (_description, products) => {
    expect(inspectGroupCart(group(), store([...products])).issues).toHaveLength(1);
  });
  it("segnala una scelta obbligatoria omessa", () => {
    expect(textReasons(group([line({ optionIds: ["format:tonda"], selections: [{ optionId: "format:tonda", quantity: 1 }] })]))).toMatch(/impasto/i);
  });
  it("segnala cardinalità oltre il massimo", () => {
    expect(inspectGroupCart(group([line({ selections: [{ optionId: "dough:standard", quantity: 2 }, { optionId: "format:tonda", quantity: 1 }] })]), store()).issues).toHaveLength(1);
  });
  it("segnala un’opzione esaurita", () => {
    const changed = product();
    changed.options[0] = { ...changed.options[0], available: false };
    expect(inspectGroupCart(group(), store([changed])).issues).toHaveLength(1);
  });
  it("segnala il tipo pizza cambiato", () => {
    expect(inspectGroupCart(group([line({ kind: "pizza_taste" })]), store([product({ productType: "product" })])).issues).toHaveLength(1);
  });
  it.each(["processing", "requires_action", "paid", "refund_pending", "refund_failed"] satisfies GroupSharePayment["status"][])("non rivalida quote congelate %s", status => {
    const snapshot = group([invalidLine()]);
    snapshot.participants[0].payment = { id: "quota", participantId: "host", amountCents: 800, status };
    expect(inspectGroupCart(snapshot, store())).toEqual({ pending: false, issues: [] });
  });
  it.each(["failed", "refunded"] satisfies GroupSharePayment["status"][])("rivalida quote modificabili %s", status => {
    const snapshot = group([invalidLine()]);
    snapshot.participants[0].payment = { id: "quota", participantId: "host", amountCents: 800, status };
    expect(inspectGroupCart(snapshot, store()).issues).toHaveLength(1);
  });
  it("attende il catalogo senza dichiarare eliminati i prodotti", () => {
    expect(inspectGroupCart(group(), null)).toEqual({ pending: true, issues: [] });
  });
  it("attende il catalogo promozionale e non usa quello ordinario", () => {
    const snapshot = group([line({ promotionActivationId: "promo" })]);
    expect(inspectGroupCart(snapshot, store([]))).toEqual({ pending: true, issues: [] });
    expect(inspectGroupCart(snapshot, store([]), { promo: store() })).toEqual({ pending: false, issues: [] });
    expect(inspectGroupCart(snapshot, store(), { promo: store([]) }).issues).toHaveLength(1);
  });
  it("mantiene distinti i cataloghi di due attivazioni", () => {
    const snapshot = group([line({ promotionActivationId: "prima" }), line({ promotionActivationId: "seconda" })]);
    const result = inspectGroupCart(snapshot, store(), { prima: store(), seconda: store([]) });
    expect(result.pending).toBe(false);
    expect(result.issues.map(issue => issue.lineIndex)).toEqual([1]);
    expect(inspectGroupCart(snapshot, store(), { prima: store() }).pending).toBe(true);
  });
  it("non attende il contesto promozionale di una quota congelata", () => {
    const snapshot = group([line({ promotionActivationId: "promo" })]);
    snapshot.participants[0].payment = { id: "quota", participantId: "host", amountCents: 800, status: "paid" };
    expect(inspectGroupCart(snapshot, store())).toEqual({ pending: false, issues: [] });
  });
  it.each(["meal", "box"] as const)("individua la fase non più disponibile nel %s", productType => {
    const meal = product({ id: "combo", name: "Menu", productType, options: [], groups: [], meal: { steps: [{ id: "principale", name: "Piatto principale", alternatives: [{ productId: "pizza", priceCents: 0 }] }] } });
    const snapshot = group([line({ productId: "combo", optionIds: [], selections: [], mealSelections: [{ stepId: "principale", productId: "pizza", removedIngredientIds: [], notes: "" }] })]);
    expect(textReasons(snapshot, store([meal, product({ available: false })]))).toMatch(/Piatto principale|Pizza/);
  });
  it("preserva gli argomenti e ricalcola indici e problemi dopo correzioni/cataloghi nuovi", () => {
    const snapshot = group([line(), invalidLine()]);
    snapshot.participants[1].lines = [invalidLine()];
    const before = structuredClone(snapshot);
    const catalog = store();
    const catalogBefore = structuredClone(catalog);
    expect(inspectGroupCart(snapshot, catalog).issues.map(issue => [issue.participantId, issue.lineIndex])).toEqual([["host", 1], ["guest", 0]]);
    expect(snapshot).toEqual(before);
    expect(catalog).toEqual(catalogBefore);
    const corrected = group([line()]);
    corrected.revision = 4;
    expect(inspectGroupCart(corrected, catalog).issues).toEqual([]);
    expect(inspectGroupCart(corrected, store([])).issues).toHaveLength(1);
  });
});

function screenApis(snapshot: GroupSnapshot, catalog = store()) {
  const unexpected = vi.fn(async (): Promise<never> => { throw new Error("Operazione non autorizzata dal controllo del carrello"); });
  const api: GroupOrderingApi = {
    context: vi.fn(async () => ({ activeId: snapshot.id, groups: [snapshot] })), read: vi.fn(async () => snapshot),
    leave: unexpected, cancel: unexpected, create: unexpected, join: unexpected, transfer: unexpected, rename: unexpected,
    replaceLines: unexpected, removeParticipant: unexpected, close: unexpected, quote: unexpected, checkout: unexpected,
    recover: unexpected, payShare: unexpected, reconcileShare: unexpected, refundShare: unexpected
  };
  const individualApi: IndividualApi = {
    session: vi.fn(async () => ({ actor: { id: "utente", name: "Andrea", email: "andrea@example.test" }, superadmin: false, storeIds: [] })),
    catalog: vi.fn(async () => catalog), stores: unexpected, quote: unexpected, checkout: unexpected, orders: unexpected,
    reconcile: unexpected, action: unexpected, notes: unexpected, saveStore: unexpected, invite: unexpected
  };
  return { api, individualApi, unexpected };
}

describe("PersistentGroupScreen — accesso al checkout", () => {
  it("non autorizza la navigazione prima che il catalogo sia caricato", async () => {
    const snapshot = group();
    const apis = screenApis(snapshot);
    let finishCatalog!: (value: IndividualStore) => void;
    apis.individualApi.catalog = vi.fn(() => new Promise<IndividualStore>(resolve => { finishCatalog = resolve; }));
    const locationBefore = window.location.href;
    renderDom(<PersistentGroupScreen {...apis} initialGroup={snapshot} groupId={snapshot.id} view="cart" />);
    await domWaitFor(() => expect(apis.individualApi.catalog).toHaveBeenCalled());
    expect(domScreen.getAllByRole("status")).toHaveLength(1);
    expect(domScreen.queryByRole("link", { name: /Vai al checkout/ })).toBeNull();
    expect(window.location.href).toBe(locationBefore);
    expect(apis.unexpected).not.toHaveBeenCalled();
    finishCatalog(store());
    const link = await domScreen.findByRole("link", { name: /Vai al checkout/ });
    expect(link.getAttribute("href")).toBe("/ordina/checkout");
    expect(link.getAttribute("aria-disabled")).not.toBe("true");
    expect(apis.unexpected).not.toHaveBeenCalled();
  });
  it("mantiene il link per le righe valide", async () => {
    const snapshot = group();
    const apis = screenApis(snapshot);
    renderDom(<PersistentGroupScreen {...apis} initialGroup={snapshot} groupId={snapshot.id} view="cart" />);
    const link = await domScreen.findByRole("link", { name: /Vai al checkout/ });
    expect(link.getAttribute("href")).toBe("/ordina/checkout");
    expect(apis.unexpected).not.toHaveBeenCalled();
  });
  it("blocca il clic, espone motivi e un comando tastiera senza modificare le righe altrui", async () => {
    const snapshot = group();
    snapshot.participants[1].lines = [invalidLine()];
    const before = structuredClone(snapshot);
    const apis = screenApis(snapshot);
    renderDom(<PersistentGroupScreen {...apis} initialGroup={snapshot} groupId={snapshot.id} view="cart" />);
    const link = await domScreen.findByRole("link", { name: /Vai al checkout/ });
    await domWaitFor(() => expect(apis.individualApi.catalog).toHaveBeenCalled());
    expect(domFireEvent.click(link)).toBe(false);
    const correct = await domScreen.findByRole("button", { name: /Correggi il carrello/ });
    expect(correct.tabIndex).toBeGreaterThanOrEqual(0);
    expect(await domScreen.findByText(/Extra Datterini gialli non più disponibile/)).toBeTruthy();
    domFireEvent.click(correct);
    await domWaitFor(() => {
      const focused = document.activeElement;
      expect(focused?.textContent).toContain("Extra Datterini gialli non più disponibile");
      const participantDetails = focused?.closest("details");
      expect(participantDetails?.open).toBe(true);
      expect(participantDetails?.textContent).toContain("Giulia");
    });
    expect(domScreen.getAllByText(/Giulia/).length).toBeGreaterThan(0);
    expect(domScreen.getAllByText(/Pizza/).length).toBeGreaterThan(0);
    expect(snapshot).toEqual(before);
    expect(apis.unexpected).not.toHaveBeenCalled();
  });
  it("l’ingresso diretto invalido mostra il carrello senza quotare né mostrare consegna e pagamento", async () => {
    const snapshot = group([invalidLine()]);
    const apis = screenApis(snapshot);
    renderDom(<PersistentGroupScreen {...apis} initialGroup={snapshot} groupId={snapshot.id} view="checkout" />);
    expect(await domScreen.findByText(/Carrello condiviso/)).toBeTruthy();
    expect(await domScreen.findByText(/Extra Datterini gialli non più disponibile/)).toBeTruthy();
    expect(domScreen.queryByText(/Consegna e pagamento/)).toBeNull();
    expect(apis.api.quote).not.toHaveBeenCalled();
    expect(apis.unexpected).not.toHaveBeenCalled();
  });
  it("conserva il checkout già aperto quando un catalogo successivo invalida le righe", async () => {
    const snapshot = group();
    const apis = screenApis(snapshot);
    const catalogRead = vi.fn<IndividualApi["catalog"]>().mockResolvedValue(store());
    apis.individualApi.catalog = catalogRead;
    const quote = vi.fn<GroupOrderingApi["quote"]>().mockResolvedValue({ revision: snapshot.revision, quote: {
      fingerprint: "preventivo", subtotalCents: 800, deliveryCents: 0, totalCents: 800,
      slotId: "fascia", slotStartsAt: "2027-01-01T18:00:00.000Z",
      lines: [{ productId: "pizza", name: "Pizza", quantity: 1, unitCents: 800, optionIds: line().optionIds, notes: line().notes }]
    } });
    apis.api.quote = quote;
    const rendered = renderDom(<PersistentGroupScreen {...apis} initialGroup={snapshot} groupId={snapshot.id} view="checkout" refreshVersion={0} />);
    expect(await domScreen.findByRole("heading", { name: "Consegna e pagamento" })).toBeTruthy();
    await domWaitFor(() => expect(quote).toHaveBeenCalled());
    const initialCatalogReads = catalogRead.mock.calls.length;
    catalogRead.mockResolvedValue(store([product({ available: false })]));
    rendered.rerender(<PersistentGroupScreen {...apis} initialGroup={snapshot} groupId={snapshot.id} view="checkout" refreshVersion={1} />);
    await domWaitFor(() => expect(catalogRead.mock.calls.length).toBeGreaterThan(initialCatalogReads));
    expect(await domScreen.findByRole("heading", { name: "Consegna e pagamento" })).toBeTruthy();
    expect(domScreen.queryByRole("heading", { name: "Carrello condiviso" })).toBeNull();
    expect(apis.api.checkout).not.toHaveBeenCalled();
    expect(apis.unexpected).not.toHaveBeenCalled();
  });
  it("rimuove i motivi obsoleti dopo una revisione corretta senza scrivere altre modifiche", async () => {
    const snapshot = group([invalidLine()]);
    const apis = screenApis(snapshot);
    const read = vi.fn<GroupOrderingApi["read"]>().mockResolvedValue(snapshot);
    apis.api.read = read;
    const rendered = renderDom(<PersistentGroupScreen {...apis} initialGroup={snapshot} groupId={snapshot.id} view="cart" refreshVersion={0} />);
    const link = await domScreen.findByRole("link", { name: /Vai al checkout/ });
    await domWaitFor(() => expect(apis.individualApi.catalog).toHaveBeenCalled());
    expect(domFireEvent.click(link)).toBe(false);
    expect(await domScreen.findByText(/Extra Datterini gialli non più disponibile/)).toBeTruthy();
    const corrected = group();
    corrected.revision = snapshot.revision + 1;
    read.mockResolvedValue(corrected);
    apis.api.context = vi.fn(async () => ({ activeId: corrected.id, groups: [corrected] }));
    rendered.rerender(<PersistentGroupScreen {...apis} initialGroup={snapshot} groupId={snapshot.id} view="cart" refreshVersion={1} />);
    await domWaitFor(() => expect(domScreen.queryByText(/Extra Datterini gialli non più disponibile/)).toBeNull());
    expect(domScreen.queryByRole("button", { name: /Correggi il carrello/ })).toBeNull();
    expect(domScreen.getByRole("link", { name: /Vai al checkout/ }).getAttribute("href")).toBe("/ordina/checkout");
    expect(apis.unexpected).not.toHaveBeenCalled();
  });
  it("ricalcola il carrello anche quando viene corretto soltanto il catalogo", async () => {
    const snapshot = group();
    const apis = screenApis(snapshot);
    const catalogRead = vi.fn<IndividualApi["catalog"]>().mockResolvedValue(store([product({ available: false })]));
    apis.individualApi.catalog = catalogRead;
    const rendered = renderDom(<PersistentGroupScreen {...apis} initialGroup={snapshot} groupId={snapshot.id} view="cart" refreshVersion={0} />);
    const link = await domScreen.findByRole("link", { name: /Vai al checkout/ });
    await domWaitFor(() => expect(catalogRead).toHaveBeenCalled());
    expect(domFireEvent.click(link)).toBe(false);
    expect(await domScreen.findByRole("button", { name: /Correggi il carrello/ })).toBeTruthy();
    const initialCatalogReads = catalogRead.mock.calls.length;
    catalogRead.mockResolvedValue(store());
    rendered.rerender(<PersistentGroupScreen {...apis} initialGroup={snapshot} groupId={snapshot.id} view="cart" refreshVersion={1} />);
    await domWaitFor(() => expect(catalogRead.mock.calls.length).toBeGreaterThan(initialCatalogReads));
    await domWaitFor(() => expect(domScreen.queryByRole("button", { name: /Correggi il carrello/ })).toBeNull());
    expect(domScreen.getByRole("link", { name: /Vai al checkout/ }).getAttribute("href")).toBe("/ordina/checkout");
    expect(apis.unexpected).not.toHaveBeenCalled();
  });
});
