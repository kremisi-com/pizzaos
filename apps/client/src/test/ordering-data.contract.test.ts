import { describe, expect, it, vi } from "vitest";
import type { GroupContext, GroupOrderingApi, GroupSnapshot, IndividualApi, IndividualCart, IndividualCheckout, IndividualSession, IndividualStore, UpdateSignal } from "@pizzaos/domain";
import { createOrderingData } from "../composition/ordering-data";

const store: IndividualStore = { id: "A", name: "Sede", latitude: 45, longitude: 9, acceptingOrders: true, ingredients: [], products: [], slots: [], deliveryBands: [] };
const guest: IndividualSession = { actor: null, superadmin: false, storeIds: [] };
const member: IndividualSession = { actor: { id: "X", name: "Cliente", email: "x@example.test" }, superadmin: false, storeIds: ["A"] };
const context: GroupContext = { activeId: null, groups: [] };
const group: GroupSnapshot = { id: "G", storeId: "A", name: "Gruppo", status: "open", revision: 1, participants: [], role: "host", participantId: "X" };
const cart: IndividualCart = { storeId: "A", mode: "pickup", slotId: "slot", notes: "Note originali", lines: [{ productId: "pizza", quantity: 2, optionIds: ["olive"], notes: "Ben cotta" }] };
const checkout: IndividualCheckout = { cart, fingerprint: "server-fingerprint", phone: "123456", method: "card", idempotencyKey: "original-key" };
const uncertain = new Error("Risposta persa dopo possibile commit");
const unexpected = async (): Promise<never> => { throw uncertain; };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function setup() {
  const individual = {
    session: vi.fn<IndividualApi["session"]>().mockResolvedValue(guest),
    stores: vi.fn<IndividualApi["stores"]>().mockResolvedValue([store]),
    catalog: vi.fn<IndividualApi["catalog"]>().mockImplementation(async id => ({ ...store, id })),
    orders: vi.fn<IndividualApi["orders"]>().mockResolvedValue([]),
    quote: vi.fn<IndividualApi["quote"]>(unexpected), checkout: vi.fn<IndividualApi["checkout"]>(unexpected),
    reconcile: vi.fn<IndividualApi["reconcile"]>(unexpected), action: vi.fn<IndividualApi["action"]>(unexpected), notes: vi.fn<IndividualApi["notes"]>(unexpected),
    saveStore: vi.fn<IndividualApi["saveStore"]>().mockResolvedValue(store), invite: vi.fn<IndividualApi["invite"]>(unexpected),
    additionQuote: vi.fn<NonNullable<IndividualApi["additionQuote"]>>(unexpected), additions: vi.fn<NonNullable<IndividualApi["additions"]>>(unexpected),
    searchDeliveryAddresses: vi.fn<NonNullable<IndividualApi["searchDeliveryAddresses"]>>().mockResolvedValue([]),
  } satisfies IndividualApi;
  const groups = {
    context: vi.fn<GroupOrderingApi["context"]>().mockResolvedValue(context), read: vi.fn<GroupOrderingApi["read"]>().mockResolvedValue(group),
    leave: vi.fn<GroupOrderingApi["leave"]>(unexpected), cancel: vi.fn<GroupOrderingApi["cancel"]>(unexpected), create: vi.fn<GroupOrderingApi["create"]>(unexpected),
    join: vi.fn<GroupOrderingApi["join"]>(unexpected), transfer: vi.fn<GroupOrderingApi["transfer"]>(unexpected), rename: vi.fn<GroupOrderingApi["rename"]>(unexpected),
    replaceLines: vi.fn<GroupOrderingApi["replaceLines"]>(unexpected), removeParticipant: vi.fn<GroupOrderingApi["removeParticipant"]>(unexpected), close: vi.fn<GroupOrderingApi["close"]>(unexpected),
    quote: vi.fn<GroupOrderingApi["quote"]>(unexpected), checkout: vi.fn<GroupOrderingApi["checkout"]>(unexpected), recover: vi.fn<GroupOrderingApi["recover"]>(unexpected),
    payShare: vi.fn<GroupOrderingApi["payShare"]>(unexpected), reconcileShare: vi.fn<GroupOrderingApi["reconcileShare"]>(unexpected), refundShare: vi.fn<GroupOrderingApi["refundShare"]>(unexpected),
  } satisfies GroupOrderingApi;
  return { individual, groups, data: createOrderingData({ individual, groups }) };
}
const signal = (topic: UpdateSignal["topic"], scopeId = "A", revision = "opaque-revision"): UpdateSignal => ({ scopeKind: "store", scopeId, topic, revision });

describe("verifica della sessione invalidata prima di delegare intenti protetti", () => {
  it.each([
    { operation: "quote", changed: false }, { operation: "quote", changed: true },
    { operation: "orders", changed: false }, { operation: "orders", changed: true },
    { operation: "context", changed: false }, { operation: "context", changed: true },
    { operation: "checkout", changed: false }, { operation: "checkout", changed: true },
  ] as const)("$operation attende la sessione condivisa con identità cambiata=$changed", async ({ operation, changed }) => {
    const { data, individual, groups } = setup(); individual.session.mockResolvedValue(member); await data.individual.session();
    const epoch = data.getSessionEpoch(); data.invalidate([signal("access")]);
    const checking = deferred<IndividualSession>(); individual.session.mockReturnValueOnce(checking.promise);
    const protectedCall = operation === "quote" ? data.individual.quote(cart)
      : operation === "orders" ? data.individual.orders("A")
      : operation === "context" ? data.groups.context("A") : data.individual.checkout(checkout);
    const outcome = protectedCall.then(value => ({ value, error: undefined }), (error: unknown) => ({ value: undefined, error }));
    // Anche un secondo consumer esplicito deve condividere la stessa lettura sessione.
    const sessionConsumer = data.individual.session();
    await Promise.resolve(); await Promise.resolve();
    const delegated = operation === "quote" ? individual.quote : operation === "orders" ? individual.orders : operation === "context" ? groups.context : individual.checkout;
    const callsBeforeSession = delegated.mock.calls.length;
    const current: IndividualSession = changed ? { actor: { id: "Y", name: "Cliente B", email: "b@example.test" }, superadmin: false, storeIds: ["B"] } : { ...member, storeIds: [...member.storeIds] };
    checking.resolve(current); await expect(sessionConsumer).resolves.toEqual(current); const result = await outcome;
    expect(callsBeforeSession).toBe(0); expect(individual.session).toHaveBeenCalledTimes(2);
    if (changed) {
      expect(result.error).toHaveProperty("code", "superseded_read"); expect(delegated).not.toHaveBeenCalled();
      expect(data.getSessionEpoch()).toBeGreaterThan(epoch); expect(data.peekSession()).toEqual(current); expect(data.peekContext("A")).toBeUndefined();
    } else {
      expect(delegated).toHaveBeenCalledTimes(1); expect(data.getSessionEpoch()).toBe(epoch);
      if (operation === "quote" || operation === "checkout") expect(result.error).toBe(uncertain);
      else { expect(result.error).toBeUndefined(); expect(result.value).toEqual(operation === "orders" ? [] : context); }
      if (operation === "quote") expect(individual.quote.mock.calls[0]![0]).toBe(cart);
      if (operation === "checkout") expect(individual.checkout.mock.calls[0]![0]).toBe(checkout);
      if (operation === "orders") expect(individual.orders).toHaveBeenCalledWith("A");
      if (operation === "context") expect(groups.context).toHaveBeenCalledWith("A");
    }
  });
});

describe("errori di accesso tardivi da un'epoca precedente", () => {
  it.each([
    { operation: "orders", code: "unauthorized" }, { operation: "orders", code: "forbidden" },
    { operation: "checkout", code: "unauthorized" }, { operation: "checkout", code: "forbidden" },
  ] as const)("$operation di A con $code tardivo non revoca sessione B", async ({ operation, code }) => {
    const { data, individual, groups } = setup();
    const contextA: GroupContext = { activeId: group.id, groups: [group] };
    individual.session.mockResolvedValue(member); groups.context.mockResolvedValue(contextA);
    await data.individual.session(); await Promise.all([data.groups.context("A"), data.individual.catalog("A")]);
    const old = deferred<never>();
    if (operation === "orders") individual.orders.mockReturnValueOnce(old.promise);
    else individual.checkout.mockReturnValueOnce(old.promise);
    const pending = operation === "orders" ? data.individual.orders("A") : data.individual.checkout(checkout);
    const outcome = pending.then(() => undefined, (error: unknown) => error);
    data.reset();
    const sessionB: IndividualSession = { actor: { id: "Y", name: "Cliente B", email: "b@example.test" }, superadmin: false, storeIds: ["B"] };
    const groupB: GroupSnapshot = { ...group, id: "GB", storeId: "B", participantId: "Y", name: "Gruppo B" };
    const contextB: GroupContext = { activeId: groupB.id, groups: [groupB] };
    individual.session.mockResolvedValue(sessionB); groups.context.mockResolvedValue(contextB);
    await data.individual.session(); await Promise.all([data.groups.context("B"), data.individual.catalog("B")]);
    const epochB = data.getSessionEpoch(); const subscriber = vi.fn(); data.subscribeSession(subscriber);
    const denied = Object.assign(new Error("Risposta della precedente identità A"), { code }); old.reject(denied);
    const error = await outcome;
    if (operation === "orders") expect(error).toHaveProperty("code", "superseded_read");
    else expect(error).toBe(denied);
    expect(data.getSessionEpoch()).toBe(epochB); expect(subscriber).not.toHaveBeenCalled(); expect(data.peekSession()).toEqual(sessionB);
    expect(data.peekContext("A")).toBeUndefined(); expect(data.peekCatalog("A")).toBeUndefined();
    if (operation === "orders") { expect(data.peekContext("B")).toEqual(contextB); expect(data.peekCatalog("B")?.id).toBe("B"); }
    // Per le mutazioni è ammessa l'invalidazione prudente delle risorse business di B.
    if (data.peekContext("B")) expect(data.peekContext("B")).toEqual(contextB);
    expect(individual.session).toHaveBeenCalledTimes(2);
    expect(individual.orders).toHaveBeenCalledTimes(operation === "orders" ? 1 : 0); expect(individual.checkout).toHaveBeenCalledTimes(operation === "checkout" ? 1 : 0);
  });
});

describe("contratto pubblico delle letture coordinate", () => {
  it("condivide quattro letture concorrenti e riusa i successi tra navigazioni", async () => {
    const { data, individual, groups } = setup();
    expect(data.peekSession()).toBeUndefined(); expect(data.peekStores()).toBeUndefined();
    expect(data.peekCatalog("A")).toBeUndefined(); expect(data.peekContext("A")).toBeUndefined();
    const read = () => Promise.all([data.individual.session(), data.individual.stores(), data.individual.catalog("A"), data.groups.context("A")]);
    const [first, second] = await Promise.all([read(), read()]);
    expect(second).toEqual(first); await read();
    for (const port of [individual.session, individual.stores, individual.catalog, groups.context]) expect(port).toHaveBeenCalledOnce();
    expect(data.peekSession()).toEqual(guest); expect(data.peekStores()).toEqual([store]);
    expect(data.peekCatalog("A")).toEqual(store); expect(data.peekContext("A")).toEqual(context);
  });

  it("avvia catalogo e contesto anche mentre sessione e sedi sono sospese", async () => {
    const { data, individual, groups } = setup(); const session = deferred<IndividualSession>(); const stores = deferred<IndividualStore[]>();
    individual.session.mockReturnValue(session.promise); individual.stores.mockReturnValue(stores.promise);
    const pending = Promise.all([data.individual.session(), data.individual.stores()]);
    await expect(data.individual.catalog("A")).resolves.toEqual(store); await data.groups.context("A");
    expect(groups.context).toHaveBeenCalledWith("A"); session.resolve(guest); stores.resolve([store]); await pending;
  });

  it("separa sedi e istanze browser", async () => {
    const { data, individual, groups } = setup();
    await Promise.all([data.individual.catalog("A"), data.individual.catalog("B"), data.groups.context("A"), data.groups.context("B")]);
    expect(data.peekCatalog("B")?.id).toBe("B"); expect(individual.catalog).toHaveBeenCalledTimes(2); expect(groups.context).toHaveBeenCalledTimes(2);
    const other = createOrderingData({ individual, groups }); expect(other.peekCatalog("A")).toBeUndefined();
    await other.individual.catalog("A"); expect(individual.catalog).toHaveBeenCalledTimes(3);
  });

  it("condivide l'errore senza trasformarlo in ospite e consente retry", async () => {
    const { data, individual } = setup(); const failure = deferred<IndividualSession>(); individual.session.mockReturnValueOnce(failure.promise);
    const first = data.individual.session(); const second = data.individual.session();
    const checked = Promise.all([expect(first).rejects.toBe(uncertain), expect(second).rejects.toBe(uncertain)]);
    failure.reject(uncertain); await checked; expect(individual.session).toHaveBeenCalledOnce(); expect(data.peekSession()).toBeUndefined();
    await expect(data.individual.session()).resolves.toEqual(guest); expect(individual.session).toHaveBeenCalledTimes(2);
  });

  it("non conserva errori di catalogo o contesto e conserva veri successi vuoti", async () => {
    const { data, individual, groups } = setup(); individual.catalog.mockRejectedValueOnce(uncertain); groups.context.mockRejectedValueOnce(uncertain); individual.stores.mockResolvedValue([]);
    await expect(data.individual.catalog("A")).rejects.toBe(uncertain); await expect(data.groups.context("A")).rejects.toBe(uncertain);
    expect(data.peekCatalog("A")).toBeUndefined(); expect(data.peekContext("A")).toBeUndefined();
    await data.individual.catalog("A"); await data.groups.context("A"); await data.individual.stores(); await data.individual.stores();
    expect(individual.catalog).toHaveBeenCalledTimes(2); expect(groups.context).toHaveBeenCalledTimes(2); expect(individual.stores).toHaveBeenCalledOnce(); expect(data.peekStores()).toEqual([]);
  });

  it.each(["catalog", "configuration"] as const)("%s invalida solo catalogo pertinente e lista sedi", async topic => {
    const { data, individual, groups } = setup();
    await Promise.all([data.individual.session(), data.individual.stores(), data.individual.catalog("A"), data.individual.catalog("B"), data.groups.context("A")]);
    data.invalidate([signal(topic)]); expect(data.peekCatalog("A")).toBeUndefined(); expect(data.peekStores()).toBeUndefined(); expect(data.peekCatalog("B")?.id).toBe("B");
    await Promise.all([data.individual.session(), data.individual.stores(), data.individual.catalog("A"), data.individual.catalog("B"), data.groups.context("A")]);
    expect(individual.session).toHaveBeenCalledOnce(); expect(groups.context).toHaveBeenCalledOnce(); expect(individual.stores).toHaveBeenCalledTimes(2); expect(individual.catalog).toHaveBeenCalledTimes(3);
  });

  it.each(["orders", "wallet", "promotions"] as const)("%s non rilegge catalogo", async topic => {
    const { data, individual } = setup(); await data.individual.catalog("A"); data.invalidate([signal(topic)]); await data.individual.catalog("A"); expect(individual.catalog).toHaveBeenCalledOnce();
  });

  it.each(["groups", "context"] as const)("%s invalida i contesti senza toccare catalogo", async topic => {
    const { data, individual, groups } = setup(); await data.groups.context("A"); await data.individual.catalog("A");
    data.invalidate([signal(topic)]); expect(data.peekContext("A")).toBeUndefined(); await data.groups.context("A"); await data.individual.catalog("A");
    expect(groups.context).toHaveBeenCalledTimes(2); expect(individual.catalog).toHaveBeenCalledOnce();
  });

  it.each([undefined, [], [signal("access")]] as const)("invalidazione generale/accesso ritira tutti i successi: %j", async signals => {
    const { data } = setup(); await Promise.all([data.individual.session(), data.individual.stores(), data.individual.catalog("A"), data.groups.context("A")]);
    data.invalidate(signals); expect(data.peekSession()).toBeUndefined(); expect(data.peekStores()).toBeUndefined(); expect(data.peekCatalog("A")).toBeUndefined(); expect(data.peekContext("A")).toBeUndefined();
  });

  it("deduplica revisioni opache per tupla, senza confronti numerici né collisioni tra sedi/topic", async () => {
    const { data, individual } = setup(); await data.individual.catalog("A");
    data.invalidate([signal("catalog", "A", "z")]); await data.individual.catalog("A");
    data.invalidate([signal("catalog", "A", "z")]); await data.individual.catalog("A"); expect(individual.catalog).toHaveBeenCalledTimes(2);
    data.invalidate([signal("catalog", "A", "a")]); await data.individual.catalog("A"); expect(individual.catalog).toHaveBeenCalledTimes(3);
    data.invalidate([signal("configuration", "A", "a")]); await data.individual.catalog("A"); expect(individual.catalog).toHaveBeenCalledTimes(4);
    await data.individual.catalog("B"); data.invalidate([signal("catalog", "B", "a")]); await data.individual.catalog("B"); expect(individual.catalog).toHaveBeenCalledTimes(6);
  });

  it("un topic futuro nella sede corrente provoca riconciliazione conservativa", async () => {
    const { data, individual } = setup(); await data.individual.catalog("A");
    // Simula un payload realtime futuro al confine runtime del contratto TypeScript.
    const unknown = { ...signal("catalog"), topic: "future-topic" } as unknown as UpdateSignal;
    data.invalidate([unknown]); expect(data.peekCatalog("A")).toBeUndefined(); await data.individual.catalog("A"); expect(individual.catalog).toHaveBeenCalledTimes(2);
  });

  it("invalidazione a metà fetch e burst non consegnano il vecchio risultato e condividono la rilettura", async () => {
    const { data, individual } = setup(); const old = deferred<IndividualStore>(); const fresh = deferred<IndividualStore>();
    individual.catalog.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
    const first = data.individual.catalog("A"); const second = data.individual.catalog("A");
    data.invalidate([signal("catalog", "A", "1")]); data.invalidate([signal("catalog", "A", "2")]); data.invalidate([signal("catalog", "A", "3")]);
    const third = data.individual.catalog("A"); old.resolve({ ...store, name: "Obsoleto" });
    const current = { ...store, name: "Corrente" }; fresh.resolve(current);
    expect(await Promise.all([first, second, third])).toEqual([current, current, current]); expect(data.peekCatalog("A")).toEqual(current); expect(individual.catalog).toHaveBeenCalledTimes(2);
  });

  it("non confonde risposte invertite di sedi diverse", async () => {
    const { data, individual } = setup(); const a = deferred<IndividualStore>(); const b = deferred<IndividualStore>(); individual.catalog.mockImplementation(id => id === "A" ? a.promise : b.promise);
    const pendingA = data.individual.catalog("A"); const pendingB = data.individual.catalog("B"); b.resolve({ ...store, id: "B" }); await pendingB; a.resolve(store); await pendingA;
    expect(data.peekCatalog("B")?.id).toBe("B"); expect(data.peekCatalog("A")?.id).toBe("A");
  });

  it("reset cambia epoca, notifica subscriber e rifiuta letture tardive senza contaminare la nuova epoca", async () => {
    const { data, individual } = setup(); const old = deferred<IndividualStore>(); individual.catalog.mockReturnValueOnce(old.promise);
    const pending = data.individual.catalog("A"); const rejected = expect(pending).rejects.toHaveProperty("code", "superseded_read");
    const subscriber = vi.fn(); const unsubscribe = data.subscribeSession(subscriber); const epoch = data.getSessionEpoch(); data.reset();
    expect(data.getSessionEpoch()).toBeGreaterThan(epoch); expect(subscriber).toHaveBeenCalledOnce();
    const fresh = { ...store, name: "Nuova epoca" }; individual.catalog.mockResolvedValue(fresh); await data.individual.catalog("A"); old.resolve(store); await rejected;
    expect(data.peekCatalog("A")).toEqual(fresh); unsubscribe(); data.reset(); expect(subscriber).toHaveBeenCalledOnce();
  });

  it.each(["prima", "dopo"])("una sessione della vecchia epoca risolta %s della nuova rifiuta senza sostituire l'identità", async completion => {
    const { data, individual } = setup(); const old = deferred<IndividualSession>(); const fresh = deferred<IndividualSession>();
    individual.session.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
    const previous = data.individual.session(); const rejected = expect(previous).rejects.toHaveProperty("code", "superseded_read");
    data.reset(); const resetEpoch = data.getSessionEpoch(); const subscriber = vi.fn(); data.subscribeSession(subscriber);
    const current = data.individual.session();
    if (completion === "prima") {
      old.resolve(member); await rejected; expect(data.peekSession()).toBeUndefined();
      expect(data.getSessionEpoch()).toBe(resetEpoch); expect(subscriber).not.toHaveBeenCalled();
    }
    fresh.resolve(guest); await expect(current).resolves.toEqual(guest);
    const currentEpoch = data.getSessionEpoch(); const notifications = subscriber.mock.calls.length;
    if (completion === "dopo") { old.resolve(member); await rejected; }
    expect(data.peekSession()).toEqual(guest); expect(data.getSessionEpoch()).toBe(currentEpoch);
    expect(subscriber).toHaveBeenCalledTimes(notifications); expect(individual.session).toHaveBeenCalledTimes(2);
  });

  it.each([
    { code: "unauthorized", resource: "context" }, { code: "forbidden", resource: "context" },
    { code: "unauthorized", resource: "orders" }, { code: "forbidden", resource: "orders" },
  ] as const)("la revoca $code durante $resource ritira dati e letture tardive senza retry automatico", async ({ code, resource }) => {
    const { data, individual, groups } = setup(); individual.session.mockResolvedValue(member);
    await Promise.all([data.individual.session(), data.individual.stores(), data.individual.catalog("A"), data.groups.context("A")]);
    const lateCatalog = deferred<IndividualStore>(); individual.catalog.mockReturnValueOnce(lateCatalog.promise);
    const late = data.individual.catalog("B"); const lateOutcome = late.then(() => undefined, (error: unknown) => error);
    const denied = Object.assign(new Error("Accesso revocato"), { code });
    const changed = vi.fn(); data.subscribeSession(changed); const epoch = data.getSessionEpoch();
    if (resource === "context") {
      data.invalidate([signal("context")]); groups.context.mockRejectedValueOnce(denied);
      await expect(data.groups.context("A")).rejects.toHaveProperty("code", code);
    } else {
      individual.orders.mockRejectedValueOnce(denied); await expect(data.individual.orders("A")).rejects.toHaveProperty("code", code);
    }
    lateCatalog.resolve({ ...store, id: "B" }); const lateError = await lateOutcome;
    expect(data.getSessionEpoch()).toBeGreaterThan(epoch); expect(changed).toHaveBeenCalledOnce();
    expect(data.peekSession()).toBeUndefined(); expect(data.peekStores()).toBeUndefined();
    expect(data.peekCatalog("A")).toBeUndefined(); expect(data.peekContext("A")).toBeUndefined();
    expect(lateError).toHaveProperty("code", "superseded_read"); expect(data.peekCatalog("B")).toBeUndefined();
    expect(individual.session).toHaveBeenCalledOnce(); expect(individual.catalog).toHaveBeenCalledTimes(2);
    expect(groups.context).toHaveBeenCalledTimes(resource === "context" ? 2 : 1); expect(individual.orders).toHaveBeenCalledTimes(resource === "orders" ? 1 : 0);
  });

  it.each(["actor", "permessi", "superadmin", "logout"])("il cambio di %s ritira risorse precedenti e letture pendenti", async change => {
    const old = deferred<GroupContext>(); const ports = setup();
    // L'istanza da verificare conserva gli stessi port, senza dipendere da dettagli interni.
    ports.individual.session.mockResolvedValue(member); await ports.data.individual.session(); await ports.data.individual.catalog("A");
    ports.groups.context.mockReturnValueOnce(old.promise); const pending = ports.data.groups.context("A"); const rejected = expect(pending).rejects.toHaveProperty("code", "superseded_read");
    const subscriber = vi.fn(); ports.data.subscribeSession(subscriber); const epoch = ports.data.getSessionEpoch();
    ports.data.invalidate([signal("access")]);
    const nextSession = change === "actor" ? { ...member, actor: { ...member.actor!, id: "Y" } }
      : change === "permessi" ? { ...member, storeIds: ["B"] }
      : change === "superadmin" ? { ...member, superadmin: true } : guest;
    ports.individual.session.mockResolvedValue(nextSession);
    await ports.data.individual.session(); expect(ports.data.getSessionEpoch()).toBeGreaterThan(epoch); expect(subscriber).toHaveBeenCalled(); old.resolve(context); await rejected;
    expect(ports.data.peekContext("A")).toBeUndefined(); expect(ports.data.peekCatalog("A")).toBeUndefined();
  });

  it("refresh della stessa identità e permessi non cambia epoca anche con nuovo oggetto", async () => {
    const { data, individual } = setup(); individual.session.mockResolvedValue(member); await data.individual.session(); const epoch = data.getSessionEpoch();
    data.invalidate([signal("access")]); individual.session.mockResolvedValue({ ...member, actor: { ...member.actor! }, storeIds: [...member.storeIds] }); await data.individual.session(); expect(data.getSessionEpoch()).toBe(epoch);
  });

  it("l'ordine dei permessi sede non cambia identità, epoca o notifiche", async () => {
    const { data, individual } = setup(); individual.session.mockResolvedValue({ ...member, storeIds: ["A", "B"] });
    await data.individual.session(); const epoch = data.getSessionEpoch(); const changed = vi.fn(); data.subscribeSession(changed);
    data.invalidate([signal("access")]); individual.session.mockResolvedValue({ ...member, actor: { ...member.actor! }, storeIds: ["B", "A"] });
    await expect(data.individual.session()).resolves.toMatchObject({ storeIds: ["B", "A"] });
    expect(data.getSessionEpoch()).toBe(epoch); expect(changed).not.toHaveBeenCalled(); expect(individual.session).toHaveBeenCalledTimes(2);
  });

  it("storico, dettagli gruppo e preventivi non vengono conservati né reinterpretati", async () => {
    const { data, individual, groups } = setup();
    await Promise.all([data.individual.orders("A"), data.individual.orders("A"), data.groups.read("G", "invite"), data.groups.read("G", "invite")]);
    expect(individual.orders).toHaveBeenCalledTimes(2); expect(groups.read).toHaveBeenCalledTimes(2); expect(groups.read).toHaveBeenCalledWith("G", "invite");
    await data.individual.catalog("A"); await expect(data.individual.quote(cart)).rejects.toBe(uncertain); await expect(data.individual.quote(cart)).rejects.toBe(uncertain);
    expect(individual.quote).toHaveBeenCalledTimes(2); expect(individual.quote).toHaveBeenLastCalledWith(cart); expect(data.peekCatalog("A")).toEqual(store);
  });

  it("due checkout intenzionali restano distinti, conservano argomento e errore e non sono ritentati", async () => {
    const { data, individual } = setup(); const pending = deferred<Awaited<ReturnType<IndividualApi["checkout"]>>>(); individual.checkout.mockReturnValue(pending.promise);
    const first = data.individual.checkout(checkout); const second = data.individual.checkout(checkout);
    const checked = Promise.all([expect(first).rejects.toBe(uncertain), expect(second).rejects.toBe(uncertain)]); expect(first).not.toBe(second);
    pending.reject(uncertain); await checked; expect(individual.checkout).toHaveBeenCalledTimes(2);
    expect(individual.checkout.mock.calls[0][0]).toBe(checkout); expect(individual.checkout.mock.calls[1][0]).toBe(checkout);
  });

  it("una mutazione riuscita restituisce esattamente il risultato e invalida catalogo/sedi/contesti", async () => {
    const { data, individual, groups } = setup(); await Promise.all([data.individual.catalog("A"), data.individual.stores(), data.groups.context("A")]);
    await expect(data.individual.saveStore(store, "conferma-indirizzo")).resolves.toBe(store); expect(individual.saveStore).toHaveBeenCalledWith(store, "conferma-indirizzo");
    expect(data.peekCatalog("A")).toBeUndefined(); expect(data.peekStores()).toBeUndefined(); expect(data.peekContext("A")).toBeUndefined();
    await Promise.all([data.individual.catalog("A"), data.individual.stores(), data.groups.context("A")]); expect(individual.catalog).toHaveBeenCalledTimes(2); expect(individual.stores).toHaveBeenCalledTimes(2); expect(groups.context).toHaveBeenCalledTimes(2);
  });
});

const mutations: { name: string; invoke: (individual: IndividualApi, groups: GroupOrderingApi) => Promise<unknown> }[] = [
  { name: "checkout individuale", invoke: api => api.checkout(checkout) },
  { name: "azione ordine", invoke: api => api.action("O", { action: "cancel" }) },
  { name: "note ordine", invoke: api => api.notes("O", "Note originali") },
  { name: "invito", invoke: api => api.invite("A", "x@example.test") },
  { name: "aggiunte", invoke: api => api.additions!("O", { lines: cart.lines, fingerprint: "fp", idempotencyKey: "key" }) },
  { name: "creazione gruppo", invoke: (_, api) => api.create({ storeId: "A", lines: cart.lines, idempotencyKey: "key" }) },
  { name: "uscita gruppo", invoke: (_, api) => api.leave("G", { revision: 1, idempotencyKey: "key" }) },
  { name: "annullamento gruppo", invoke: (_, api) => api.cancel("G", { revision: 1, idempotencyKey: "key" }) },
  { name: "join gruppo", invoke: (_, api) => api.join("G", { inviteToken: "invite", lines: cart.lines, idempotencyKey: "key" }) },
  { name: "trasferimento", invoke: (_, api) => api.transfer("G", { revision: 1, lines: cart.lines, idempotencyKey: "key" }) },
  { name: "rinomina gruppo", invoke: (_, api) => api.rename("G", { name: "Nome", revision: 1 }) },
  { name: "righe gruppo", invoke: (_, api) => api.replaceLines("G", { participantId: "X", revision: 1, lines: cart.lines }) },
  { name: "rimozione partecipante", invoke: (_, api) => api.removeParticipant("G", { participantId: "X", revision: 1 }) },
  { name: "chiusura gruppo", invoke: (_, api) => api.close("G", { revision: 1 }) },
  { name: "checkout gruppo", invoke: (_, api) => api.checkout("G", { revision: 1, fingerprint: "fp", fulfillment: cart, phone: "123", method: "card", idempotencyKey: "key" }) },
  { name: "pagamento quota", invoke: (_, api) => api.payShare("G", { revision: 1, idempotencyKey: "key" }) },
  { name: "rimborso quota", invoke: (_, api) => api.refundShare("G", { paymentId: "P", idempotencyKey: "key" }) },
];
describe("mutazioni incerte attraverso il contratto pubblico", () => {
  it.each(mutations)("$name conserva l'errore e forza riconciliazione senza retry", async ({ invoke }) => {
    const { data, individual, groups } = setup(); await Promise.all([data.individual.stores(), data.individual.catalog("A"), data.groups.context("A")]);
    await expect(invoke(data.individual, data.groups)).rejects.toBe(uncertain);
    const calls = [...Object.values(individual), ...Object.values(groups)].filter(mock => mock.mock.calls.length > 0);
    // Tre letture di warmup e una sola scrittura: nessun retry automatico.
    expect(calls.reduce((sum, mock) => sum + mock.mock.calls.length, 0)).toBe(4);
    expect(data.peekCatalog("A")).toBeUndefined(); expect(data.peekStores()).toBeUndefined(); expect(data.peekContext("A")).toBeUndefined();
    await Promise.all([data.individual.stores(), data.individual.catalog("A"), data.groups.context("A")]);
    expect(individual.catalog).toHaveBeenCalledTimes(2); expect(individual.stores).toHaveBeenCalledTimes(2); expect(groups.context).toHaveBeenCalledTimes(2);
  });
});

it("non rimonta B nel documento Sandbox di A dopo il cambio cookie in un’altra scheda", async () => {
  const { individual, groups } = setup();
  const onChange = vi.fn();
  const data = createOrderingData({ individual, groups }, { actorId: "X", onChange });
  individual.session.mockResolvedValue(member);
  await data.individual.session();
  const old = deferred<IndividualStore>();
  individual.catalog.mockReturnValueOnce(old.promise);
  const pending = data.individual.catalog("A");
  await Promise.resolve();
  individual.session.mockResolvedValue({ ...member, actor: { id: "B", name: "B", email: "b@example.test" } });
  data.invalidate();
  await expect(data.individual.session()).rejects.toMatchObject({ code: "superseded_read" });
  expect(onChange).toHaveBeenCalledTimes(1);
  old.resolve(store);
  await expect(pending).rejects.toMatchObject({ code: "superseded_read" });
  expect(data.peekSession()).toBeUndefined();
  expect(data.peekCatalog("A")).toBeUndefined();
  await expect(data.individual.checkout(checkout)).rejects.toMatchObject({ code: "superseded_read" });
  expect(individual.checkout).not.toHaveBeenCalled();
  individual.session.mockResolvedValue(member);
  await expect(data.individual.session()).rejects.toMatchObject({ code: "superseded_read" });
  const reloaded = createOrderingData({ individual, groups }, { actorId: "X", onChange });
  expect(await reloaded.individual.session()).toEqual(member);
});
