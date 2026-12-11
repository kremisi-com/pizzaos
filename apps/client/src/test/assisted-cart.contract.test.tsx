import type { AssistedCartPreview, GroupContext, GroupSnapshot, IndividualCart, IndividualOrder } from "@pizzaos/domain";
import {
  cleanupDom as cleanup, domFireEvent as fireEvent, domScreen as screen, domWaitFor as waitFor, renderDom as render
} from "@pizzaos/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistedCartScreen } from "../composition/assisted-cart-screen";
import { readIndividualDraft, writeIndividualDraft } from "../features/individual-ordering/draft";
import { beginOrderModification, readOrderModification } from "../features/individual-ordering/order-modification";

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const id = "40e63cba-1a25-4396-8c28-b2cecdfb3224";
const storeId = "roma";
const page = `/ordina/carrello/assistito/${id}`;
const base = "/api/pilot/v1/pilot";
const localCart: IndividualCart = {
  storeId,
  mode: "pickup",
  slotId: null,
  notes: "",
  lines: [{ productId: "diavola", quantity: 1, notes: "", optionIds: [] }]
};
const assistedCart: IndividualCart = {
  storeId,
  mode: "delivery",
  slotId: null,
  notes: "",
  lines: [{ productId: "margherita", quantity: 2, notes: "", optionIds: ["basilico"] }]
};
const preview = (): AssistedCartPreview => ({
  id,
  expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  cart: assistedCart,
  lines: [{ productId: "margherita", name: "Margherita", quantity: 2, unitCents: 850, optionIds: ["basilico"] }],
  subtotalCents: 1700,
  currency: "EUR"
});
const activeGroup: GroupSnapshot = {
  id: "gruppo-in-corso",
  name: "Cena condivisa",
  storeId,
  status: "open",
  revision: 1,
  participants: [{ id: "host", name: "Cliente", host: true, lines: localCart.lines }],
  role: "host",
  participantId: "host"
};
const awaitingPayment: IndividualOrder = {
  id: "ordine-in-corso",
  storeId,
  customerId: "cliente",
  cart: localCart,
  quote: {
    fingerprint: "preventivo-verificato",
    subtotalCents: 900,
    deliveryCents: 0,
    totalCents: 900,
    slotId: "sera",
    slotStartsAt: "2030-01-01T18:00:00.000Z",
    lines: [{ ...localCart.lines[0], name: "Diavola", unitCents: 900 }]
  },
  contact: { name: "Cliente", email: "cliente@example.test", phone: "3331234567" },
  status: "pending_payment",
  payment: "requires_action",
  method: "card",
  notes: "",
  createdAt: "2030-01-01T12:00:00.000Z",
  submittedAt: null,
  acceptanceDeadline: null,
  reservationExpiresAt: "2030-01-01T19:00:00.000Z",
  reservationReleased: false,
  unavailableProductIds: [],
  providerIntentId: "pi_prova",
  refundId: null,
  refundAttempt: 0,
  revision: 1
};

function setup(options: { groups?: GroupContext; orders?: IndividualOrder[]; unauthorized?: boolean } = {}) {
  const saved = preview();
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
    if (init?.method && init.method !== "GET") throw new Error(`Scrittura HTTP inattesa sul percorso ${url.pathname}`);
    if (url.pathname === `${base}/assisted-carts/${id}`) {
      return options.unauthorized
        ? Response.json({ code: "unauthorized", message: "Accedi per continuare." }, { status: 401 })
        : Response.json(saved);
    }
    if (url.pathname === `${base}/groups/context` && url.searchParams.get("storeId") === storeId) {
      return Response.json(options.groups ?? { activeId: null, groups: [] });
    }
    if (url.pathname === `${base}/orders`) return Response.json(options.orders ?? []);
    throw new Error(`Lettura HTTP inattesa sul percorso ${url.pathname}`);
  });
  vi.stubGlobal("fetch", fetch);
  render(<AssistedCartScreen id={id} />);
}

const confirmName = /usa questo carrello|sostituisci carrello/i;
async function confirmButton() {
  return screen.findByRole("button", { name: confirmName });
}

function expectBlocked() {
  expect(readIndividualDraft(localStorage)).toEqual(localCart);
  expect(router.push).not.toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
}

beforeEach(() => {
  writeIndividualDraft(localStorage, localCart);
  window.history.replaceState(null, "", page);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("Contratto della preview del carrello assistito", () => {
  it("mostra i prodotti e aggiorna il carrello del browser soltanto dopo conferma", async () => {
    setup();

    await screen.findByText(/Margherita/i);
    const confirm = await confirmButton();
    expect(readIndividualDraft(localStorage)).toEqual(localCart);
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();

    fireEvent.click(confirm);

    await waitFor(() => expect(readIndividualDraft(localStorage)).toEqual(assistedCart));
    expect(router.replace).toHaveBeenCalledWith("/ordina/carrello");
  });

  it("chiede una nuova conferma quando il carrello cambia durante la preview", async () => {
    setup();
    const confirm = await confirmButton();
    const updated: IndividualCart = { ...localCart, lines: [{ ...localCart.lines[0], quantity: 3 }] };
    writeIndividualDraft(localStorage, updated);

    fireEvent.click(confirm);

    await screen.findByText(/carrello.*cambiat/i);
    expect(readIndividualDraft(localStorage)).toEqual(updated);
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();

    fireEvent.click(await confirmButton());
    await waitFor(() => expect(readIndividualDraft(localStorage)).toEqual(assistedCart));
  });

  it("dà precedenza al gruppo attivo e conserva il carrello", async () => {
    setup({ groups: { activeId: activeGroup.id, groups: [activeGroup] } });

    fireEvent.click(await confirmButton());
    await screen.findByRole("link", { name: "Apri il carrello attuale" });

    expectBlocked();
  });

  it("dà precedenza a un pagamento da recuperare e conserva il carrello", async () => {
    setup({ orders: [awaitingPayment] });

    fireEvent.click(await confirmButton());
    await screen.findByRole("link", { name: "Recupera pagamento" });

    expectBlocked();
  });

  it("dà precedenza alla modifica di un ordine e conserva entrambe le bozze", async () => {
    const modification = beginOrderModification(localStorage, {
      ...awaitingPayment, status: "awaiting_acceptance", payment: "paid"
    });
    setup();

    fireEvent.click(await confirmButton());
    await screen.findByText(/modifica.*ordine|ordine.*modifica/i);

    expectBlocked();
    expect(readOrderModification(localStorage)).toEqual(modification);
  });

  it("offre l’accesso e ritorna alla preview dopo una risposta 401", async () => {
    setup({ unauthorized: true });

    const login = await screen.findByRole("link", { name: /accedi/i });
    const url = new URL(login.getAttribute("href") ?? "", window.location.origin);
    expect(url.pathname).toBe("/accesso");
    expect(url.searchParams.get("ritorno")).toBe(page);
    expect(screen.queryByRole("button", { name: confirmName })).toBeNull();
    expectBlocked();
  });
});
