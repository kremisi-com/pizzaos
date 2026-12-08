"use client";

import type { RestaurantStoreOverview } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useState } from "react";
import type { RestaurantBillingApi } from "./billing-contract";
import { useBillingAction } from "./use-billing-action";
import { errorMessage, formatDate } from "./presentation";
import styles from "./restaurant-onboarding.module.css";

interface RenewalChange { expected: boolean; periodEndsAt: string }

export function StoreRenewalActions({ storeId, overview, disabled, api, onOverview }: {
  storeId: string;
  overview: RestaurantStoreOverview;
  disabled: boolean;
  api: Pick<RestaurantBillingApi, "renewal" | "store">;
  onOverview: (overview: RestaurantStoreOverview) => void;
}) {
  const [change, setChange] = useState<RenewalChange | null>(null);
  const [requiresRead, setRequiresRead] = useState(false);
  const [notice, setNotice] = useState("");
  const action = useBillingAction();
  const open = overview.periodEndsAt !== null && Date.parse(overview.periodEndsAt) > Date.now()
    && overview.renews !== null && overview.billingStatus !== "ended" && overview.billingStatus !== "pending";
  const changed = change !== null && (overview.renews !== change.expected || overview.periodEndsAt !== change.periodEndsAt || !open);

  function apply(input: RenewalChange) {
    void action.run(async active => {
      setNotice("");
      const readOutcome = async () => {
        const observed = await api.store(storeId);
        if (!active()) return;
        onOverview(observed);
        setRequiresRead(false);
        setChange(null);
        return observed;
      };
      const confirmOutcome = async () => {
        const observed = await readOutcome();
        if (!active()) return;
        if (observed?.renews === !input.expected) {
          setNotice(input.expected ? "Disdetta programmata a fine periodo." : "Rinnovo riattivato.");
        } else {
          throw new Error("Il rinnovo non è cambiato. Controlla lo stato prima di confermare di nuovo.");
        }
      };
      if (requiresRead) return confirmOutcome();
      try {
        const saved = await api.renewal(storeId, input.expected, !input.expected, input.periodEndsAt);
        if (!active()) return;
        onOverview(saved);
        setChange(null);
        if (saved.renews !== !input.expected) throw new Error("Il rinnovo è cambiato. Verifica lo stato.");
        setNotice(input.expected ? "Disdetta programmata a fine periodo." : "Rinnovo riattivato.");
      } catch (failure) {
        if (!active()) return;
        if (failure && typeof failure === "object" && "status" in failure && failure.status === 409) {
          setChange(null);
          await readOutcome().catch(() => undefined);
          throw failure;
        }
        setRequiresRead(true);
        try { await confirmOutcome(); } catch {
          if (active()) throw new Error(errorMessage(failure));
        }
      }
    });
  }

  return <>
    {notice && <p role="status">{notice}</p>}
    {action.error && <p className={styles.error} role="alert">{action.error}</p>}
    {change ? <div className={styles.confirmation}>
      <p>{requiresRead ? "Verifica l’esito prima di ripetere l’operazione."
        : changed ? "Il rinnovo è cambiato. Verifica lo stato prima di confermare."
        : change.expected ? `Il servizio resterà attivo fino al ${formatDate(change.periodEndsAt)}.` : "Riattivare il rinnovo automatico?"}</p>
      <Button type="button" disabled={disabled || action.busy || (!requiresRead && changed)} onClick={() => apply(change)}>
        {requiresRead ? "Verifica esito" : "Conferma"}
      </Button>
      <Button type="button" variant="secondary" disabled={action.busy || requiresRead} onClick={() => {
        setChange(null);
        setRequiresRead(false);
      }}>Annulla</Button>
    </div> : open && overview.renews !== null && overview.periodEndsAt && <Button type="button" variant="secondary" disabled={disabled || action.busy}
      onClick={() => {
        if (overview.renews !== null && overview.periodEndsAt) setChange({ expected: overview.renews, periodEndsAt: overview.periodEndsAt });
      }}>{overview.renews ? "Programma disdetta" : "Riattiva rinnovo"}</Button>}
  </>;
}
