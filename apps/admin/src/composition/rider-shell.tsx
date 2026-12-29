"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { RiderSession } from "@pizzaos/domain";
import { BRAND_ASSETS } from "@pizzaos/brand";
import { BrandLogo } from "@pizzaos/ui";
import { RiderDeliveriesScreen } from "../features/rider-deliveries";
import { SignOutButton } from "../features/identity/components/sign-in-screen";
import { createRiderDeliveryApi, createRiderTrackingApi } from "./api/rider-delivery-api";
import styles from "./pilot-extensions.module.css";
import { isOperationalSandbox } from "./sandbox-capabilities";
import { usePilotUpdates } from "./use-pilot-updates";

export function RiderShell() {
  const sandbox = isOperationalSandbox();
  const api = useMemo(() => {
    const delivery = createRiderDeliveryApi();
    return sandbox ? { ...delivery, push: undefined } : delivery;
  }, [sandbox]);
  const trackingApi = useMemo(() => sandbox ? undefined : createRiderTrackingApi(), [sandbox]);
  const [session, setSession] = useState<RiderSession | null>(null);
  const reading = useRef(false);
  const onReading = useCallback((active: boolean) => { reading.current = active; }, []);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [soundVersion, setSoundVersion] = useState(0);
  const state = usePilotUpdates(session?.actor ? [{ kind: "rider", id: "self" }] : [], signals => {
    if (signals.length) setSoundVersion(value => value + 1);
    setRefreshVersion(value => value + 1);
  }, true, () => { if (!reading.current) setRefreshVersion(value => value + 1); });
  return <><div className={styles.riderAccount}><div className={styles.riderBrand}><BrandLogo src={BRAND_ASSETS.mark} width={30} /><span>Area rider</span></div><SignOutButton allowDemo={false} /></div>
    {session?.actor && session.storeIds.length > 0 && state !== "live" && <p role="status">{state === "connecting" ? "Connessione agli aggiornamenti in corso" : "Aggiornamenti interrotti. Riprovo al ritorno della connessione."}</p>}
    <RiderDeliveriesScreen api={api} trackingApi={trackingApi} loginUrl="/accesso?area=rider" refreshVersion={refreshVersion} soundVersion={soundVersion} onSessionChanged={setSession} onReading={onReading} />
  </>;
}
