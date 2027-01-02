"use client";

import { useSyncExternalStore } from "react";

export const RIDER_SIMULATION_LABEL = "posizione rider simulata";
const keyPrefix = "pizzaos.rider-simulation.";
const changed = "pizzaos:rider-simulation";

function subscribe(notify: () => void) {
  function onStorage(event: StorageEvent) {
    if (!event.key || event.key.startsWith(keyPrefix)) notify();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changed, notify);
  };
}

export function useRiderSimulation(accountId: string | null): boolean {
  return useSyncExternalStore(subscribe, () => {
    if (!accountId || process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION === "1") return false;
    try { return window.localStorage.getItem(keyPrefix + accountId) === "1"; }
    catch { return false; }
  }, () => false);
}

export function setRiderSimulation(accountId: string, enabled: boolean): boolean {
  try {
    if (process.env.NEXT_PUBLIC_PIZZAOS_PRODUCTION === "1") return false;
    const key = keyPrefix + accountId;
    if (enabled) window.localStorage.setItem(key, "1");
    else window.localStorage.removeItem(key);
    window.dispatchEvent(new Event(changed));
    return true;
  } catch { return false; }
}
