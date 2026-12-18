import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GroupOrderingApi, GroupPaymentResult, GroupSharePayment, GroupSnapshot, IndividualApi, IndividualStore } from "@pizzaos/domain";
import { cleanupDom as cleanup, renderDom as render, domScreen as screen, domFireEvent as fireEvent, domWaitFor as waitFor, domWithin as within } from "@pizzaos/testing";
import { PersistentGroupScreen } from "../features/group-order/components/persistent-group-screen";

const stripe = vi.hoisted(() => ({
  nextId: 0,
  instances: [] as { id: number; active: boolean; value: string; confirm: (secret: string) => Promise<void>; unmount: () => void }[],
  confirm: vi.fn<(id: number, secret: string, value: string) => Promise<void>>(async () => {})
}));

vi.mock("../features/individual-ordering", async importOriginal => {
  const actual = await importOriginal<typeof import("../features/individual-ordering")>();
  const React = await import("react");
  function InstanceStripeFields({ onReady }: { onReady: (confirm: ((secret: string) => Promise<void>) | null) => void }) {
    const [instance] = React.useState(() => {
      const current = {
        id: ++stripe.nextId,
        active: false,
        value: "",
        unmount: vi.fn(),
        confirm: vi.fn(async (secret: string) => {
          if (!current.active) throw new Error("I campi carta originali sono stati smontati");
          await stripe.confirm(current.id, secret, current.value);
          if (!current.active) throw new Error("I campi carta sono stati smontati durante il 3DS");
        })
      };
      stripe.instances.push(current);
      return current;
    });
    const [value, setValue] = React.useState("");
    React.useEffect(() => {
      instance.active = true;
      return () => { instance.active = false; instance.unmount(); };
    }, [instance]);
    React.useEffect(() => { onReady(instance.confirm); return () => onReady(null); }, [instance, onReady]);
    return <input aria-label="Dati carta sicuri" data-instance={instance.id} value={value}
      onChange={event => { instance.value = event.target.value; setValue(event.target.value); }} />;
  }
  return { ...actual, IndividualStripeFields: InstanceStripeFields };
});

const store: IndividualStore = {
  id: "store", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true,
  ingredients: [], deliveryBands: [], slots: [],
  products: [{ id: "pizza", name: "Pizza", description: "Pomodoro", priceCents: 800, available: true, ingredients: {}, allergens: [], options: [] }]
};
const initial: GroupSnapshot = {
  id: "group", name: "Basilico Vivace", storeId: "store", status: "open", revision: 2,
  role: "participant", participantId: "alice",
  participants: [
    { id: "alice", name: "Alice", host: false, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] },
    { id: "marco", name: "Marco", host: true, lines: [{ productId: "pizza", quantity: 1, optionIds: [], notes: "" }] }
  ]
};
const payment: GroupSharePayment = { id: "same-share", participantId: "alice", amountCents: 800, status: "requires_action" };
const cardValue = "campi compilati nell'istanza originale";

function snapshot(share: GroupSharePayment, revision: number): GroupSnapshot {
  return {
    ...initial, revision,
    participants: initial.participants.map(person => person.id === share.participantId ? {
      ...person, payment: share,
      quotedLines: [{ productId: "pizza", name: "Pizza", quantity: 1, unitCents: share.amountCents, optionIds: [], notes: "" }]
    } : person)
  };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(complete => { resolve = complete; });
  return { promise, resolve };
}

function ports(group: GroupSnapshot = initial) {
  const unexpected = vi.fn(async (): Promise<never> => { throw new Error("Unexpected public port call"); });
  const individualApi: IndividualApi = {
    session: vi.fn(async () => ({ actor: { id: "alice", name: "Alice", email: "alice@example.test" }, superadmin: false, storeIds: [] })),
    stores: vi.fn(async () => [store]), catalog: vi.fn(async () => store), orders: vi.fn(async () => []),
    quote: unexpected, checkout: unexpected, reconcile: unexpected, action: unexpected, notes: unexpected,
    saveStore: unexpected, invite: unexpected
  };
  const paid = { ...payment, status: "paid" as const };
  const api: GroupOrderingApi = {
    context: unexpected, leave: unexpected, cancel: unexpected, create: unexpected, read: vi.fn(async () => group),
    join: unexpected, transfer: unexpected, rename: unexpected, replaceLines: unexpected, removeParticipant: unexpected,
    close: unexpected, quote: unexpected, checkout: unexpected, recover: unexpected,
    payShare: vi.fn(async () => ({ group: snapshot(payment, 3), payment, clientSecret: "share-secret" })),
    reconcileShare: vi.fn(async () => ({ group: snapshot(paid, 5), payment: paid })), refundShare: unexpected
  };
  return { api, individualApi };
}

async function openAndFillCard() {
  fireEvent.click(await screen.findByRole("button", { name: "Paga la mia quota" }));
  const fields = await screen.findByLabelText("Dati carta sicuri");
  fireEvent.change(fields, { target: { value: cardValue } });
  expect(fields).toHaveProperty("value", cardValue);
  return fields;
}

function expectOriginalFields(fields: HTMLElement) {
  expect(screen.getByLabelText("Dati carta sicuri")).toBe(fields);
  expect(fields).toHaveProperty("value", cardValue);
  expect(stripe.instances).toHaveLength(1);
  expect(stripe.instances[0].active).toBe(true);
  expect(stripe.instances[0].unmount).not.toHaveBeenCalled();
}

async function expectCanonicalPaid(api: GroupOrderingApi) {
  await waitFor(() => expect(api.reconcileShare).toHaveBeenLastCalledWith("group", "same-share"));
  await waitFor(() => expect(screen.queryByLabelText("Dati carta sicuri")).toBeNull());
  const dock = screen.getByRole("complementary");
  expect(within(dock).queryByRole("button", { name: "Paga la mia quota" })).toBeNull();
  expect(within(dock).queryByRole("button", { name: /recupera.*(?:quota|pagamento)/i })).toBeNull();
}

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });

afterEach(() => {
  cleanup();
  stripe.instances.length = 0;
  stripe.nextId = 0;
  stripe.confirm.mockReset().mockImplementation(async () => {});
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("quota personale durante aggiornamenti concorrenti", () => {
  it("offre Satispay per la quota e riconcilia al rientro solo la quota selezionata", async () => {
    const { api, individualApi } = ports();
    const available = { ...store, checkoutCard: "acct_sede", acceptsSatispay: true };
    vi.mocked(individualApi.catalog).mockResolvedValue(available);
    const walletPayment = { ...payment, wallet: "satispay" as const, stripeAccount: "acct_sede" };
    const pending = snapshot(walletPayment, 3);
    vi.mocked(api.payShare).mockResolvedValue({ group: pending, payment: walletPayment });
    const first = render(<PersistentGroupScreen api={api} individualApi={individualApi} initialGroup={initial} view="cart" />);
    fireEvent.click(await screen.findByRole("button", { name: "Paga la mia quota" }));
    fireEvent.change(await screen.findByLabelText("Come paghi?"), { target: { value: "satispay" } });
    fireEvent.click(screen.getByRole("button", { name: "Conferma pagamento quota" }));
    await waitFor(() => expect(api.payShare).toHaveBeenCalledWith("group", expect.objectContaining({ wallet: "satispay" })));
    first.unmount();
    const returned = ports(pending);
    window.history.replaceState(null, "", "/ordina/carrello#ritorno-satispay=same-share");
    render(<PersistentGroupScreen api={returned.api} individualApi={returned.individualApi} initialGroup={pending} view="cart" />);
    await waitFor(() => expect(returned.api.reconcileShare).toHaveBeenCalledWith("group", "same-share"));
    expect(returned.api.payShare).not.toHaveBeenCalled();
    expect(window.location.hash).toBe("");
  });

  it("conserva i campi quando una read già in volo espone la quota prima della risposta payShare", async () => {
    const { api, individualApi } = ports();
    const reading = deferred<GroupSnapshot>();
    const creating = deferred<GroupPaymentResult>();
    const confirming = deferred<void>();
    vi.mocked(api.payShare).mockReturnValue(creating.promise);
    stripe.confirm.mockReturnValue(confirming.promise);
    const view = render(<PersistentGroupScreen api={api} individualApi={individualApi} initialGroup={initial} view="cart" />);
    const fields = await openAndFillCard();
    await waitFor(() => expect(api.read).toHaveBeenCalledTimes(1));
    vi.mocked(api.read).mockReturnValueOnce(reading.promise);
    view.rerender(<PersistentGroupScreen api={api} individualApi={individualApi} initialGroup={initial} view="cart" refreshVersion={1} />);
    await waitFor(() => expect(api.read).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Conferma pagamento quota" }));
    await waitFor(() => expect(api.payShare).toHaveBeenCalledTimes(1));
    await act(async () => { reading.resolve(snapshot(payment, 3)); await reading.promise; });
    expectOriginalFields(fields);
    expect(stripe.confirm).not.toHaveBeenCalled();
    await act(async () => { creating.resolve({ group: snapshot(payment, 3), payment, clientSecret: "share-secret" }); await creating.promise; });
    await waitFor(() => expect(stripe.confirm).toHaveBeenCalledWith(1, "share-secret", cardValue));
    expectOriginalFields(fields);
    await act(async () => { confirming.resolve(); await confirming.promise; });
    await expectCanonicalPaid(api);
    expect(api.payShare).toHaveBeenCalledTimes(1);
    expect(api.reconcileShare).toHaveBeenCalledTimes(1);
  });

  it("mantiene l'istanza compilata durante il 3DS e il successivo aggiornamento remoto", async () => {
    const { api, individualApi } = ports();
    const confirming = deferred<void>();
    const reading = deferred<GroupSnapshot>();
    stripe.confirm.mockReturnValue(confirming.promise);
    const view = render(<PersistentGroupScreen api={api} individualApi={individualApi} initialGroup={initial} view="cart" />);
    const fields = await openAndFillCard();
    await waitFor(() => expect(api.read).toHaveBeenCalledTimes(1));
    vi.mocked(api.read).mockReturnValueOnce(reading.promise);
    view.rerender(<PersistentGroupScreen api={api} individualApi={individualApi} initialGroup={initial} view="cart" refreshVersion={1} />);
    await waitFor(() => expect(api.read).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole("button", { name: "Conferma pagamento quota" }));
    await waitFor(() => expect(stripe.confirm).toHaveBeenCalledWith(1, "share-secret", cardValue));
    expectOriginalFields(fields);
    await act(async () => { reading.resolve(snapshot(payment, 4)); await reading.promise; });
    expectOriginalFields(fields);
    const confirm = screen.getByRole("button", { name: "Conferma pagamento quota" });
    expect(confirm).toHaveProperty("disabled", true);
    fireEvent.click(confirm);
    expect(api.payShare).toHaveBeenCalledTimes(1);
    expect(api.reconcileShare).not.toHaveBeenCalled();
    await act(async () => { confirming.resolve(); await confirming.promise; });
    await expectCanonicalPaid(api);
    expect(api.payShare).toHaveBeenCalledTimes(1);
    expect(stripe.confirm).toHaveBeenCalledTimes(1);
  });

  it("recupera la stessa quota e conferma con i campi correnti senza creare un altro pagamento", async () => {
    const pending = snapshot(payment, 3);
    const { api, individualApi } = ports(pending);
    const recovering = deferred<GroupPaymentResult>();
    const confirming = deferred<void>();
    vi.mocked(api.reconcileShare).mockReturnValueOnce(recovering.promise);
    stripe.confirm.mockReturnValue(confirming.promise);
    render(<PersistentGroupScreen api={api} individualApi={individualApi} initialGroup={pending} view="cart" />);
    const fields = await screen.findByLabelText("Dati carta sicuri");
    fireEvent.change(fields, { target: { value: cardValue } });
    fireEvent.click(await screen.findByRole("button", { name: "Recupera pagamento quota" }));
    await waitFor(() => expect(api.reconcileShare).toHaveBeenCalledWith("group", "same-share"));
    await act(async () => {
      recovering.resolve({ group: snapshot(payment, 4), payment, clientSecret: "recovery-secret" });
      await recovering.promise;
    });
    await waitFor(() => expect(stripe.confirm).toHaveBeenCalledWith(1, "recovery-secret", cardValue));
    expectOriginalFields(fields);
    expect(api.payShare).not.toHaveBeenCalled();
    await act(async () => { confirming.resolve(); await confirming.promise; });
    await expectCanonicalPaid(api);
    expect(api.reconcileShare).toHaveBeenCalledTimes(2);
    for (const call of vi.mocked(api.reconcileShare).mock.calls) expect(call).toEqual(["group", "same-share"]);
    expect(api.payShare).not.toHaveBeenCalled();
    expect(stripe.confirm).toHaveBeenCalledTimes(1);
  });
});
