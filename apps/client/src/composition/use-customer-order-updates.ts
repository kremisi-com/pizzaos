"use client";

import { useState } from "react";
import { usePilotUpdates, updatesMessage } from "./use-pilot-updates";

/** Revision signals invalidate authoritative reads; browser timers never advance orders. */
export function useCustomerOrderUpdates() {
  const [orderPoll, setOrderPoll] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [trackingRefreshVersion, setTrackingRefreshVersion] = useState(0);
  const state = usePilotUpdates([{ kind: "customer", id: "self" }], signals => {
    if (!signals.length || signals.some(signal => signal.topic === "orders" || signal.topic === "access")) setRefreshVersion(value => value + 1);
    if (!signals.length || signals.some(signal => signal.topic === "delivery-tracking" || signal.topic === "access")) {
      setTrackingRefreshVersion(value => value + 1);
    }
  }, () => {
    setOrderPoll(value => value + 1);
    setTrackingRefreshVersion(value => value + 1);
  });
  return { orderPoll, refreshVersion, trackingRefreshVersion, connection: updatesMessage(state) };
}
