"use client";

import { useState } from "react";
import { usePilotUpdates, updatesMessage } from "./use-pilot-updates";

/** Revision signals invalidate authoritative reads; browser timers never advance orders. */
export function useCustomerOrderUpdates() {
  const [refreshVersion, setRefreshVersion] = useState(0);
  const state = usePilotUpdates([{ kind: "customer", id: "self" }], signals => {
    if (!signals.length || signals.some(signal => signal.topic === "orders" || signal.topic === "access")) setRefreshVersion(value => value + 1);
  });
  return { refreshVersion, connection: updatesMessage(state) };
}
