"use client";

import type { RestaurantStoreOverview } from "@pizzaos/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { RestaurantOnboardingApiError, restaurantOnboardingApi } from "./api/restaurant-onboarding-api";

interface Snapshot {
  storeId: string;
  version: number;
  overview: RestaurantStoreOverview | null;
  error: string;
}

export function useRestaurantStore(storeId: string, refreshVersion: number) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [version, setVersion] = useState(0);
  const currentVersion = version + refreshVersion;
  const confirmedRevision = useRef(0);
  const reload = useCallback(() => setVersion(value => value + 1), []);
  const current = snapshot?.storeId === storeId ? snapshot : null;
  const managed = Boolean(current?.overview?.registrationId && current.overview.canManage);

  useEffect(() => {
    if (!storeId) return;
    const controller = new AbortController();
    const revision = confirmedRevision.current;
    const isCurrent = () => !controller.signal.aborted && revision === confirmedRevision.current;
    void restaurantOnboardingApi.store(storeId, controller.signal).then(result => {
      if (isCurrent()) setSnapshot({ storeId, version: currentVersion, overview: result, error: "" });
    }).catch((failure: unknown) => {
      const retryable = failure instanceof RestaurantOnboardingApiError && (failure.status === 0 || failure.status >= 500);
      if (isCurrent()) setSnapshot(previous => ({
        storeId, version: currentVersion, overview: retryable && previous?.storeId === storeId ? previous.overview : null,
        error: failure instanceof Error ? failure.message : "Impossibile leggere lo stato della sede."
      }));
    });
    return () => controller.abort();
  }, [storeId, currentVersion]);

  useEffect(() => {
    if (!managed) return;
    // Stripe events can change billing and connection state during an operational session.
    const refreshVisible = () => { if (document.visibilityState === "visible") reload(); };
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [managed, reload, storeId]);

  return {
    overview: current?.overview ?? null,
    error: current?.error ?? "",
    reading: Boolean(storeId) && current?.version !== currentVersion,
    onRefresh: reload,
    onOverview(overview: RestaurantStoreOverview) {
      if (overview.storeId !== storeId) return;
      confirmedRevision.current++;
      setSnapshot({ storeId, version: currentVersion, overview, error: "" });
      reload();
    }
  };
}
