import { sandboxDemoOrigins, type AppShellSeed } from "@pizzaos/domain";
import { DEMO_STORAGE_KEY_PREFIX } from "./constants";
import { createAdminSeed, createClientSeed, createLandingSeed } from "./seeds";
import type {
  AdminSeed,
  ClientSeed,
  DemoAppId,
  DemoStorage,
  DemoStateByApp,
  PersistOptions,
  SeedOptions
} from "./types";
import { cloneData } from "./utils";

type DemoBrowser = {
  location: { origin: string };
  document: { body: { dataset: Record<string, string | undefined> } | null };
  localStorage: DemoStorage;
  sessionStorage: DemoStorage & { length: number; key(index: number): string | null };
};

/** A new verified invitation replaces only this tab's simulation. No token is stored. */
export function browserDemoStorage(browser: DemoBrowser): DemoStorage | undefined {
  try {
    const origin = browser.location.origin;
    if (origin !== sandboxDemoOrigins.admin && origin !== sandboxDemoOrigins.client) return browser.localStorage;
    const scope = browser.document.body?.dataset.sandboxDemo;
    if (!scope || !/^[a-f0-9]{64}$/.test(scope)) return undefined;
    const storage = browser.sessionStorage;
    const prefix = "pizzaos:simulation:";
    const selected = prefix + "active";
    if (storage.getItem(selected) !== scope) {
      for (let i = storage.length - 1; i >= 0; i--) {
        const key = storage.key(i);
        if (key?.startsWith(prefix)) storage.removeItem(key);
      }
      storage.setItem(selected, scope);
    }
    // A delayed callback from the previous demo cannot alter the current simulation.
    const current = () => storage.getItem(selected) === scope;
    return {
      getItem: key => current() ? storage.getItem(prefix + key) : null,
      setItem(key, value) { if (current()) storage.setItem(prefix + key, value); },
      removeItem(key) { if (current()) storage.removeItem(prefix + key); },
    };
  } catch {
    return undefined;
  }
}

export function getDemoStateStorageKey(appId: DemoAppId): string
{
  return `${DEMO_STORAGE_KEY_PREFIX}:${appId}`;
}

export function reseedDemoState<AppId extends DemoAppId>(
  appId: AppId,
  options: PersistOptions = {}
): DemoStateByApp[AppId]
{
  const seed = createSeedByApp(appId, options);

  if (options.storage)
  {
    const storageKey = getDemoStateStorageKey(appId);
    options.storage.setItem(storageKey, JSON.stringify(seed));
  }

  return seed;
}

export function resetDemoState<AppId extends DemoAppId>(
  appId: AppId,
  options: PersistOptions = {}
): DemoStateByApp[AppId]
{
  return reseedDemoState(appId, options);
}

export function recoverPersistedDemoState<AppId extends DemoAppId>(
  appId: AppId,
  persistedState: unknown,
  options: SeedOptions = {}
): DemoStateByApp[AppId]
{
  const fallbackSeed = createSeedByApp(appId, options);

  if (persistedState === undefined || persistedState === null)
  {
    return fallbackSeed;
  }

  const parsedState = parsePersistedState(persistedState);

  if (!parsedState || !isValidAppSeed(parsedState, appId))
  {
    return fallbackSeed;
  }

  if (appId === "admin")
  {
    const adminState = parsedState as Partial<AdminSeed>;

    if (!hasValidAdminActiveStoreDataset(adminState) || !hasValidAdminIdentity(adminState))
    {
      return createAdminSeed(options.storeId) as DemoStateByApp[AppId];
    }
  }

  if (appId === "client")
  {
    const clientState = parsedState as Partial<ClientSeed>;

    if (!hasRequiredClientSeedFields(clientState) || !hasValidClientIdentity(clientState))
    {
      return createClientSeed() as DemoStateByApp[AppId];
    }
  }

  return cloneData(parsedState as DemoStateByApp[AppId]);
}

export function loadDemoState<AppId extends DemoAppId>(
  appId: AppId,
  options: PersistOptions = {}
): DemoStateByApp[AppId]
{
  if (!options.storage)
  {
    return createSeedByApp(appId, options);
  }

  const storageKey = getDemoStateStorageKey(appId);
  const persistedPayload = options.storage.getItem(storageKey);
  const recoveredState = recoverPersistedDemoState(appId, persistedPayload, options);

  options.storage.setItem(storageKey, JSON.stringify(recoveredState));

  return recoveredState;
}

function createSeedByApp<AppId extends DemoAppId>(appId: AppId, options: SeedOptions): DemoStateByApp[AppId]
{
  if (appId === "landing")
  {
    return createLandingSeed() as DemoStateByApp[AppId];
  }

  if (appId === "client")
  {
    return createClientSeed() as DemoStateByApp[AppId];
  }

  return createAdminSeed(options.storeId) as DemoStateByApp[AppId];
}

function parsePersistedState(persistedState: unknown): unknown
{
  if (typeof persistedState === "string")
  {
    try
    {
      return JSON.parse(persistedState);
    }
    catch
    {
      return null;
    }
  }

  return persistedState;
}

function isValidAppSeed(value: unknown, appId: DemoAppId): boolean
{
  if (!value || typeof value !== "object")
  {
    return false;
  }

  const candidate = value as Partial<AppShellSeed>;

  return candidate.surface === appId && typeof candidate.title === "string" && typeof candidate.subtitle === "string";
}

function hasValidAdminActiveStoreDataset(state: Partial<AdminSeed>): boolean
{
  if (typeof state.activeStoreId !== "string")
  {
    return false;
  }

  if (!isRecord(state.datasetsByStoreId))
  {
    return false;
  }

  if (!Object.prototype.hasOwnProperty.call(state.datasetsByStoreId, state.activeStoreId))
  {
    return false;
  }

  const activeStoreDataset = state.datasetsByStoreId[state.activeStoreId];

  return hasRequiredAdminStoreDatasetFields(activeStoreDataset);
}

function hasRequiredClientSeedFields(state: Partial<ClientSeed>): boolean
{
  return (
    isRecord(state.store) &&
    isRecord(state.menu) &&
    Array.isArray(state.products) &&
    Array.isArray(state.slots) &&
    isRecord(state.loyalty) &&
    Array.isArray(state.coupons) &&
    Array.isArray(state.activeOrders) &&
    Array.isArray(state.orderHistory) &&
    typeof state.simulationCursorIso === "string"
  );
}

function hasValidClientIdentity(state: Partial<ClientSeed>): boolean
{
  if (!isRecord(state.customer) || !isRecord(state.session))
  {
    return false;
  }

  return (
    typeof state.customer.id === "string" &&
    typeof state.customer.defaultDeliveryAddressId === "string" &&
    Array.isArray(state.customer.deliveryAddresses) &&
    typeof state.session.customerId === "string" &&
    typeof state.session.activeStoreId === "string" &&
    state.session.customerId === state.customer.id
  );
}

function hasValidAdminIdentity(state: Partial<AdminSeed>): boolean
{
  if (!isRecord(state.operator) || !isRecord(state.session))
  {
    return false;
  }

  return (
    typeof state.operator.id === "string" &&
    typeof state.session.operatorId === "string" &&
    Array.isArray(state.session.authorizedStoreIds) &&
    typeof state.session.activeStoreId === "string" &&
    state.session.operatorId === state.operator.id &&
    state.session.activeStoreId === state.activeStoreId &&
    state.session.authorizedStoreIds.includes(state.activeStoreId)
  );
}

function hasRequiredAdminStoreDatasetFields(dataset: unknown): boolean
{
  if (!isRecord(dataset))
  {
    return false;
  }

  return (
    isRecord(dataset.store) &&
    isRecord(dataset.menu) &&
    Array.isArray(dataset.menus) &&
    Array.isArray(dataset.products) &&
    Array.isArray(dataset.orders) &&
    Array.isArray(dataset.futureOrders) &&
    Array.isArray(dataset.inventory) &&
    isRecord(dataset.analytics) &&
    Array.isArray(dataset.insights) &&
    isRecord(dataset.loyaltyConfig)
  );
}

function isRecord(value: unknown): value is Record<string, unknown>
{
  return typeof value === "object" && value !== null;
}
