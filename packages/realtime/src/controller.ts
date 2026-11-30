import type { UpdateSignal, UpdatesState } from "@pizzaos/domain";

export interface LiveSubscription {
  url: string;
  query: { capability: string; expiresAt: number; queryFingerprint: string };
  nextBoundaryAt?: number;
}
export type ConnectUpdates = (
  access: LiveSubscription,
  onChange: (signals: readonly UpdateSignal[]) => void,
  onState: (state: UpdatesState) => void,
) => { renew(query: LiveSubscription["query"]): void; close(): void };

export interface UpdatesControllerOptions {
  authorize: () => Promise<LiveSubscription>;
  connect: ConnectUpdates;
  onChange: (signals: readonly UpdateSignal[]) => void;
  onState?: (state: UpdatesState) => void;
  now?: () => number;
}

/** Renew authorization without polling application data or persisting credentials. */
export function createUpdatesController(options: UpdatesControllerOptions) {
  let started = false;
  let stopped = false;
  let authorizing = false;
  let connection: ReturnType<ConnectUpdates> | undefined;
  let current: LiveSubscription | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let boundaryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryDelay = 1000;
  let generation = 0;
  const revisions = new Map<string, string>();
  const now = options.now ?? Date.now;
  const state = (value: UpdatesState) => { if (!stopped) options.onState?.(value); };

  function schedule(delay: number) {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(() => void authorize(), Math.max(1000, delay));
  }
  async function authorize() {
    if (!started || stopped || authorizing) return;
    authorizing = true;
    const request = generation;
    try {
      const access = await options.authorize();
      if (stopped || generation !== request) return;
      if (!Number.isFinite(access.query.expiresAt) || access.query.expiresAt <= now()) throw new Error("Expired subscription");
      clearTimeout(boundaryTimer);
      if (access.nextBoundaryAt !== undefined && Number.isFinite(access.nextBoundaryAt) && access.nextBoundaryAt > now()) {
        boundaryTimer = setTimeout(() => {
          if (stopped) return;
          options.onChange([]); void authorize();
        }, Math.min(2_147_483_647, access.nextBoundaryAt - now()));
      }
      if (connection && current?.url === access.url && current.query.queryFingerprint === access.query.queryFingerprint) {
        connection.renew(access.query);
      } else {
        connection?.close();
        const transportGeneration = ++generation;
        revisions.clear();
        connection = options.connect(access, signals => {
          if (stopped || transportGeneration !== generation) return;
          const incoming = new Set(signals.map(signal => JSON.stringify([signal.scopeKind, signal.scopeId, signal.topic])));
          let removed = false;
          for (const key of revisions.keys()) if (!incoming.has(key)) { revisions.delete(key); removed = true; }
          const changed = signals.filter(signal => {
            const key = JSON.stringify([signal.scopeKind, signal.scopeId, signal.topic]);
            if (revisions.get(key) === signal.revision) return false;
            revisions.set(key, signal.revision); return true;
          });
          if (changed.length || removed) options.onChange(changed);
        }, value => {
          if (stopped || transportGeneration !== generation) return;
          state(value);
          if (value === "live") retryDelay = 1000;
          if (value === "error") {
            clearTimeout(boundaryTimer);
            connection?.close(); connection = undefined; current = undefined; generation++;
            schedule(retryDelay); retryDelay = Math.min(30_000, retryDelay * 2);
          }
        });
      }
      current = access;
      schedule(access.query.expiresAt - now() - 10_000);
    } catch (error) {
      if (stopped) return;
      // A revoked grant must stop delivery immediately, even if an old capability remains valid.
      clearTimeout(boundaryTimer);
      connection?.close(); connection = undefined; current = undefined;
      generation++;
      state("error");
      const status = error !== null && typeof error === "object" && "status" in error ? error.status : undefined;
      if (status === 401 || status === 403) options.onChange([]);
      else { schedule(retryDelay); retryDelay = Math.min(30_000, retryDelay * 2); }
    } finally { authorizing = false; }
  }
  return {
    start() { if (started || stopped) return; started = true; state("connecting"); void authorize(); },
    refresh() { if (!started || stopped) return; clearTimeout(timer); void authorize(); },
    stop() {
      if (stopped) return;
      stopped = true; generation++; clearTimeout(timer); clearTimeout(boundaryTimer);
      connection?.close(); connection = undefined;
      options.onState?.("closed");
    },
  };
}
