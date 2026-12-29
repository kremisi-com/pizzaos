import type { GroupContext, GroupOrderingApi, IndividualApi, IndividualSession, IndividualStore, UpdateSignal } from "@pizzaos/domain";

export interface OrderingData {
  readonly individual: IndividualApi;
  readonly readOrderSession: IndividualApi["session"];
  readonly groups: GroupOrderingApi;
  invalidate(signals?: readonly UpdateSignal[]): void;
  reset(): void;
  peekSession(): IndividualSession | undefined;
  peekStores(): IndividualStore[] | undefined;
  peekCatalog(storeId: string): IndividualStore | undefined;
  peekContext(storeId: string): GroupContext | undefined;
  getSessionEpoch(): number;
  subscribeSession(changed: () => void): () => void;
}

interface Resource<T> { generation: number; ready: boolean; value?: T; pending?: Promise<T> }
const resource = <T>(): Resource<T> => ({ generation: 0, ready: false });
const superseded = () => Object.assign(new Error("Non è stato possibile recuperare il carrello."), { code: "superseded_read" });
const identity = (value: IndividualSession) => JSON.stringify([value.actor?.id ?? null, value.superadmin, [...value.storeIds].sort()]);

/** One instance per mounted browser application; never share this state on the server. */
export function createOrderingData(ports: { individual: IndividualApi; groups: GroupOrderingApi },
  sandbox?: { actorId: string; onChange: () => void }): OrderingData {
  let retired = false;
  const checkActive = () => { if (retired) throw superseded(); };
  let epoch = 0;
  let previousIdentity: string | undefined;
  let accessFailed = false;
  let fullInvalidationPending = false;
  const session = resource<IndividualSession>();
  const stores = resource<IndividualStore[]>();
  const catalogs = new Map<string, Resource<IndividualStore>>();
  const publicCatalogs = new Map<string, Resource<IndividualStore>>();
  const contexts = new Map<string, Resource<GroupContext>>();
  const revisions = new Map<string, string>();
  const subscribers = new Set<() => void>();
  const entry = <T>(map: Map<string, Resource<T>>, id: string) => {
    let value = map.get(id);
    if (!value) { value = resource<T>(); map.set(id, value); }
    return value;
  };
  const dirty = <T>(value: Resource<T>) => { value.generation++; value.ready = false; value.value = undefined; };
  const dirtyBusiness = () => { dirty(stores); catalogs.forEach(dirty); publicCatalogs.forEach(dirty); contexts.forEach(dirty); };
  const invalidateAll = () => { dirty(session); dirtyBusiness(); };
  const reset = () => {
    epoch++; invalidateAll(); revisions.clear();
    // Old requests must not block a request in the new authorization epoch.
    session.pending = undefined; stores.pending = undefined;
    catalogs.clear(); publicCatalogs.clear(); contexts.clear();
    subscribers.forEach(changed => changed());
  };
  const verifyAccount = (actorId: string | undefined) => {
    checkActive();
    if (sandbox && actorId !== sandbox.actorId) {
      retired = true;
      reset();
      sandbox.onChange();
      throw superseded();
    }
  };
  const readOrderSession = async () => {
    checkActive();
    const result = await ports.individual.session();
    verifyAccount(result.actor?.id);
    return result;
  };
  const revoke = (failure: unknown) => {
    if (!accessFailed && failure && typeof failure === "object" && "code" in failure && ["unauthorized", "forbidden"].includes(String(failure.code))) {
      accessFailed = true; reset();
    }
  };
  const read = <T>(value: Resource<T>, load: () => Promise<T>, accepted?: (result: T) => void): Promise<T> => {
    if (retired) return Promise.reject(superseded());
    if (value.ready) return Promise.resolve(value.value as T);
    if (value.pending) return value.pending;
    const requestEpoch = epoch;
    const generation = value.generation;
    const pending = Promise.resolve().then(load).then(result => {
      if (requestEpoch !== epoch) throw superseded();
      if (generation !== value.generation) {
        if (value.pending === pending) value.pending = undefined;
        return read(value, load, accepted);
      }
      accepted?.(result);
      value.value = result; value.ready = true; return result;
    }, failure => {
      if (requestEpoch !== epoch) throw superseded();
      if (generation !== value.generation) {
        if (value.pending === pending) value.pending = undefined;
        return read(value, load, accepted);
      }
      revoke(failure);
      throw failure;
    }).finally(() => { if (value.pending === pending) value.pending = undefined; });
    value.pending = pending;
    return pending;
  };
  const identityNeedsVerification = () => previousIdentity !== undefined && !session.ready;
  const verifyIdentity = async (requestEpoch: number) => {
    await individual.session();
    if (requestEpoch !== epoch) throw superseded();
  };
  const mutate = <Args extends unknown[], Result>(operation: (...args: Args) => Promise<Result>) => async (...args: Args): Promise<Result> => {
    checkActive();
    const requestEpoch = epoch;
    try {
      if (identityNeedsVerification()) await verifyIdentity(requestEpoch);
      if (sandbox) await readOrderSession();
      if (epoch !== requestEpoch) throw superseded();
      return await operation(...args);
    }
    catch (failure) {
      if (requestEpoch === epoch) {
        if (failure && typeof failure === "object" && "code" in failure && failure.code === "documents_required") dirty(session);
        revoke(failure);
      }
      throw failure;
    }
    finally { dirtyBusiness(); }
  };
  const readThrough = <Args extends unknown[], Result>(operation: (...args: Args) => Promise<Result>) => async (...args: Args): Promise<Result> => {
    checkActive();
    const requestEpoch = epoch;
    try {
      if (identityNeedsVerification()) await verifyIdentity(requestEpoch);
      const result = await operation(...args);
      if (requestEpoch !== epoch) throw superseded();
      accessFailed = false;
      return result;
    } catch (failure) {
      if (requestEpoch !== epoch) throw superseded();
      revoke(failure); throw failure;
    }
  };
  const confirmDocuments = ports.individual.confirmDocuments;
  const individual: IndividualApi = {
    ...ports.individual,
    ...(confirmDocuments && {
      confirmDocuments: async (input: Parameters<typeof confirmDocuments>[0]) => {
        try { return await mutate(confirmDocuments)(input); }
        finally { dirty(session); }
      }
    }),
    session: () => read(session, ports.individual.session, current => {
      verifyAccount(current.actor?.id);
      const nextIdentity = identity(current);
      if (previousIdentity !== undefined && previousIdentity !== nextIdentity) {
        accessFailed = false;
        // The session response itself belongs to the new epoch; all other responses do not.
        epoch++; dirtyBusiness(); stores.pending = undefined; catalogs.clear(); publicCatalogs.clear(); contexts.clear();
        previousIdentity = nextIdentity;
        subscribers.forEach(changed => changed());
      } else previousIdentity = nextIdentity;
    }),
    stores: () => read(stores, ports.individual.stores),
    catalog: id => read(entry(catalogs, id), () => ports.individual.catalog(id)),
    ...(ports.individual.publicCatalog ? { publicCatalog: (id: string) => read(entry(publicCatalogs, id), () => ports.individual.publicCatalog!(id)) } : {}),
    orders: readThrough(async (...args: Parameters<IndividualApi["orders"]>) => {
      const result = await ports.individual.orders(...args);
      if (sandbox) for (const order of result) verifyAccount(order.customerId);
      return result;
    }), quote: readThrough(ports.individual.quote),
    ...(ports.individual.cartPrices ? { cartPrices: readThrough(ports.individual.cartPrices) } : {}),
    ...(ports.individual.additionQuote ? { additionQuote: readThrough(ports.individual.additionQuote) } : {}),
    checkout: mutate(ports.individual.checkout), reconcile: mutate(ports.individual.reconcile),
    action: mutate(ports.individual.action), notes: mutate(ports.individual.notes),
    saveStore: mutate(ports.individual.saveStore), invite: mutate(ports.individual.invite),
    ...(ports.individual.additions ? { additions: mutate(ports.individual.additions) } : {}),
  };
  const groups: GroupOrderingApi = {
    ...ports.groups,
    context: id => {
      const requestEpoch = epoch;
      return read(entry(contexts, id), async () => {
        if (identityNeedsVerification()) await verifyIdentity(requestEpoch);
        if (requestEpoch !== epoch) throw superseded();
        return ports.groups.context(id);
      }, () => { accessFailed = false; });
    },
    read: readThrough(ports.groups.read), quote: readThrough(ports.groups.quote),
    ...(ports.groups.prices ? { prices: mutate(ports.groups.prices) } : {}),
    leave: mutate(ports.groups.leave), cancel: mutate(ports.groups.cancel), create: mutate(ports.groups.create),
    join: mutate(ports.groups.join), transfer: mutate(ports.groups.transfer), rename: mutate(ports.groups.rename),
    replaceLines: mutate(ports.groups.replaceLines), removeParticipant: mutate(ports.groups.removeParticipant), close: mutate(ports.groups.close),
    checkout: mutate(ports.groups.checkout), recover: mutate(ports.groups.recover), payShare: mutate(ports.groups.payShare),
    reconcileShare: mutate(ports.groups.reconcileShare), refundShare: mutate(ports.groups.refundShare),
  };
  return {
    individual, groups, reset, readOrderSession,
    getSessionEpoch: () => epoch,
    subscribeSession: changed => { subscribers.add(changed); return () => { subscribers.delete(changed); }; },
    peekSession: () => session.ready ? session.value : undefined,
    peekStores: () => stores.ready ? stores.value : undefined,
    peekCatalog: id => catalogs.get(id)?.ready ? catalogs.get(id)?.value : undefined,
    peekContext: id => contexts.get(id)?.ready ? contexts.get(id)?.value : undefined,
    invalidate(signals) {
      if (!signals?.length) {
        // Several subscribers can recover from the same browser event.
        if (!fullInvalidationPending) {
          fullInvalidationPending = true; queueMicrotask(() => { fullInvalidationPending = false; }); invalidateAll();
        }
        return;
      }
      for (const signal of signals) {
        const key = JSON.stringify([signal.scopeKind, signal.scopeId, signal.topic]);
        if (revisions.get(key) === signal.revision) continue;
        revisions.set(key, signal.revision);
        switch (signal.topic) {
          case "catalog": case "configuration": {
            dirty(stores);
            if (signal.scopeKind === "store" || signal.scopeKind === "public-store") {
              const catalog = catalogs.get(signal.scopeId); if (catalog) dirty(catalog);
              const publicCatalog = publicCatalogs.get(signal.scopeId); if (publicCatalog) dirty(publicCatalog);
            } else { catalogs.forEach(dirty); publicCatalogs.forEach(dirty); }
            break;
          }
          case "groups": case "context": contexts.forEach(dirty); break;
          case "access": invalidateAll(); break;
          case "orders": case "wallet": case "promotions": case "emails": case "deliveries": case "analytics": case "delivery-tracking": break;
          default: invalidateAll();
        }
      }
    },
  };
}
