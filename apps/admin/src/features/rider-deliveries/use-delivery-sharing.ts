import type { DeliveryVehicle, RiderTrackingApi, RiderTrackingState, SelectDeliveryTracking } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { shareRiderPosition, type SharingStatus } from "./share-rider-position";

type Snapshot = { owner: string; value: RiderTrackingState };
type Publisher = { owner: string; orderId: string; version: string; sequence: number };

export function useDeliverySharing(api: RiderTrackingApi | undefined, owner: string | null, refreshKey: string, eligible: readonly string[]) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [publisher, setPublisher] = useState<Publisher | null>(null);
  const [status, setStatus] = useState<SharingStatus>("waiting");
  const [error, setError] = useState("");
  const [changing, setChanging] = useState<string | null>(null);
  const scope = useRef<string | null>(null);
  const pending = useRef<symbol | null>(null);
  const refreshPending = useRef(false);
  const readId = useRef(0);
  const confirmed = snapshot?.owner === owner ? snapshot.value : null;
  const livePublisher = publisher && publisher.owner === owner && publisher.version === confirmed?.version
    && eligible.includes(publisher.orderId) ? publisher : null;

  const refresh = useCallback(async () => {
    if (!api || !owner || scope.current !== owner) return;
    if (pending.current) {
      refreshPending.current = true;
      return;
    }
    const read = ++readId.current;
    try {
      const value = await api.current();
      if (scope.current === owner && read === readId.current) setSnapshot({ owner, value });
    } catch (failure) {
      const code = failure && typeof failure === "object" && "code" in failure ? failure.code : undefined;
      if (scope.current === owner && read === readId.current && (code === "unauthorized" || code === "forbidden")) {
        setSnapshot(null);
        setPublisher(null);
      }
    }
  }, [api, owner]);

  useEffect(() => {
    scope.current = owner;
    readId.current++;
    setSnapshot(null);
    setPublisher(null);
    setError("");
    setChanging(null);
    return () => {
      scope.current = null;
      pending.current = null;
      refreshPending.current = false;
    };
  }, [api, owner]);

  useEffect(() => { void refresh(); }, [refresh, refreshKey]);

  useEffect(() => {
    if (!api || !livePublisher) return;
    return shareRiderPosition(api, livePublisher.version, livePublisher.sequence, setStatus, () => {
      setPublisher(null);
      void refresh();
    });
  }, [api, livePublisher, refresh]);

  async function change(target: { orderId: string; vehicle: DeliveryVehicle } | { orderId: null }, first = false) {
    if (!api || !owner || scope.current !== owner || pending.current || (!first && !confirmed)) return;
    const attempt = Symbol();
    const currentAttempt = () => scope.current === owner && pending.current === attempt;
    pending.current = attempt;
    readId.current++;
    setChanging(owner);
    setError("");
    if (!target.orderId) setPublisher(null);
    try {
      const before = first ? await api.current() : confirmed;
      if (!currentAttempt() || !before) return;
      setSnapshot({ owner, value: before });
      if (first && before.active) return;
      const input: SelectDeliveryTracking = { ...target, expectedVersion: before.version, version: crypto.randomUUID() };
      let next: RiderTrackingState;
      try { next = await api.select(input); }
      catch (failure) {
        next = await api.current();
        if (currentAttempt()) setSnapshot({ owner, value: next });
        if (next.version !== input.version) throw failure;
      }
      if (!currentAttempt()) return;
      setSnapshot({ owner, value: next });
      setStatus("waiting");
      setPublisher(next.active && next.version ? {
        owner, orderId: next.active.orderId, version: next.version, sequence: next.active.sequence,
      } : null);
    } catch {
      if (currentAttempt()) setError("Non è stato possibile aggiornare la condivisione della posizione.");
    } finally {
      if (currentAttempt()) {
        pending.current = null;
        setChanging(null);
        if (refreshPending.current) {
          refreshPending.current = false;
          void refresh();
        }
      }
    }
  }

  return { confirmed, change, error, changing: changing === owner && !!owner,
    publishedOrder: livePublisher?.orderId, status };
}
