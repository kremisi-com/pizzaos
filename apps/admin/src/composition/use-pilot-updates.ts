"use client";

import { isOperationalSandbox } from "./sandbox-capabilities";
import type { UpdateScope, UpdateSignal, UpdatesState } from "@pizzaos/domain";
import { useUpdates, type LiveSubscription } from "@pizzaos/realtime";
import { useCallback, useRef, useState } from "react";

export function usePilotUpdates(scopes: readonly UpdateScope[], changed: (signals: readonly UpdateSignal[]) => void, rider = false, onPoll?: () => void) {
  const [state, setState] = useState<UpdatesState>("connecting");
  const receivedBaseline = useRef(false);
  const key = JSON.stringify(scopes);
  const authorize = useCallback(async (): Promise<LiveSubscription> => {
    const response = await fetch(`/api/pilot/v1/pilot/${rider ? "rider/" : ""}realtime/subscriptions`, {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ scopes: JSON.parse(key) }),
    });
    if (!response.ok) throw Object.assign(new Error("Aggiornamenti temporaneamente non disponibili."), { status: response.status });
    return response.json() as Promise<LiveSubscription>;
  }, [key, rider]);
  useUpdates({
    authorize, enabled: scopes.length > 0,
    polling: isOperationalSandbox(),
    onPoll,
    onChange(signals) {
      // The first snapshot of a rider connection refreshes the list silently.
      const baseline = rider && !receivedBaseline.current;
      receivedBaseline.current = true;
      changed(baseline ? [] : signals);
    },
    onState(value) {
      if (value !== "live") receivedBaseline.current = false;
      setState(value);
    },
    onRefresh: () => changed([])
  });
  return state;
}
