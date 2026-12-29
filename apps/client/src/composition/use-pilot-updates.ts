"use client";

import type { UpdateScope, UpdateSignal, UpdatesState } from "@pizzaos/domain";
import { useUpdates, type LiveSubscription } from "@pizzaos/realtime";
import { useCallback, useRef, useState } from "react";
import { useOptionalOrderingData } from "./ordering-data";

export function usePilotUpdates(scopes: readonly UpdateScope[], changed: (signals: readonly UpdateSignal[]) => void, onPoll?: () => void) {
  const data = useOptionalOrderingData();
  const [state, setState] = useState<UpdatesState>("connecting");
  const connection = useRef<UpdatesState>("connecting");
  const key = JSON.stringify(scopes);
  const authorize = useCallback(async (): Promise<LiveSubscription> => {
    const response = await fetch("/api/pilot/v1/pilot/realtime/subscriptions", {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ scopes: JSON.parse(key) }),
    });
    if (!response.ok) throw Object.assign(new Error("Aggiornamenti temporaneamente non disponibili."), { status: response.status });
    return response.json() as Promise<LiveSubscription>;
  }, [key]);
  const invalidate = (signals: readonly UpdateSignal[]) => { data?.invalidate(signals); changed(signals); };
  const connectionChanged = (next: UpdatesState) => {
    const previous = connection.current; connection.current = next; setState(next);
    if (previous !== next && (next === "stale" || next === "error")) invalidate([]);
  };
  useUpdates({ authorize, enabled: scopes.length > 0,
    polling: typeof document !== "undefined" && document.body.dataset.sandboxOperational === "1",
    onPoll, onChange: invalidate, onState: connectionChanged, onRefresh: () => invalidate([]) });
  return state;
}

export function updatesMessage(state: UpdatesState) {
  return state === "live" || state === "connecting" ? ""
    : "Aggiornamenti interrotti. Riprovo al ritorno della connessione.";
}
