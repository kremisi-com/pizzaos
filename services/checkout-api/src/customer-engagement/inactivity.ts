import { currentDocument, emptyPreferences } from "./preferences";
import { createHash } from "node:crypto";
import type { CustomerCoupon, CustomerMarketingAutomationConfiguration, CustomerMarketingAutomationDelivery } from "@pizzaos/domain";
import type { CustomerEngagementOptions } from "./contract";
import { EngagementConsentChangedError } from "./repository";
import { marketingLocalDate, nextMarketingAt, marketingAdmissionAt, withinProfilingPeriod } from "./marketing-calendar";
import { readAutomationConfiguration } from "./automation-configuration";
import { automaticCouponMessage } from "./automatic-coupon-message";

export interface AutomaticDeliveryDocument extends CustomerMarketingAutomationDelivery {
  storeId: string; orderId: string; configuration: CustomerMarketingAutomationConfiguration; timeZone: string;
  attempted: ("email" | "push")[]; key: string | null; coupon: CustomerCoupon | null;
  phase?: "assigning" | "sending"; leaseUntil?: string | null;
  generation?: number;
}
export function createInactivityService(options: CustomerEngagementOptions) {
  const { repository, directory, coupons, sender } = options;
  const now = options.now ?? (() => new Date());
  const ownsAssignment = (row: AutomaticDeliveryDocument, claim: AutomaticDeliveryDocument) => row.key === claim.key && row.phase === "assigning" && row.leaseUntil === claim.leaseUntil && row.generation === claim.generation;
  async function preferences(storeId: string, customerId: string) {
    return currentDocument(await repository.read("preferences", JSON.stringify([storeId, customerId]), emptyPreferences(storeId, customerId))).preferences;
  }
  async function dispatch(found: AutomaticDeliveryDocument) {
    if (!["pending", "uncertain"].includes(found.status) || Date.parse(found.scheduledAt) > now().getTime()) return;
    const person = await directory.customer(found.customerId);
    if (!person) return;
    if (found.status === "pending" && !(await preferences(found.storeId, found.customerId)).profiling) return;
    if (found.status === "uncertain" && found.key) {
      if (found.phase === "assigning") {
        if (found.leaseUntil && Date.parse(found.leaseUntil) > now().getTime()) return;
        await repository.transact("automation-delivery", found.id, found, row => {
          if (row.phase !== "assigning" || row.key !== found.key || row.leaseUntil && Date.parse(row.leaseUntil) > now().getTime()) return;
          row.status = "pending"; row.key = null; row.phase = undefined; row.leaseUntil = null;
          row.attempted = []; row.scheduledAt = marketingAdmissionAt(now().toISOString(), row.timeZone, row.configuration.inactivitySendTime);
        });
        found = await repository.read("automation-delivery", found.id, found);
        if (found.status !== "pending" || Date.parse(found.scheduledAt) > now().getTime()) return;
      } else {
      let outcome: "sent" | "rejected" | "uncertain";
      try { outcome = await sender.reconcile(found.key); } catch { outcome = "uncertain"; }
      await repository.transact("automation-delivery", found.id, found, row => {
        if (row.key !== found.key || row.status !== "uncertain") return;
        if (outcome === "sent") { row.status = "sent"; row.reason = null; }
        else if (outcome === "rejected") { row.status = "pending"; row.key = null; }
      });
      if (outcome !== "rejected") return;
      found = await repository.read("automation-delivery", found.id, found);
      }
    }
    // Reconcile admitted sends first. Even a queued fallback needs a still eligible purchase.
    if (found.status !== "pending" || !coupons.lastCompleted) return;
    const current = (await coupons.lastCompleted(found.storeId)).find(item => item.customerId === found.customerId);
    const eligible = () => current?.orderId === found.orderId && withinProfilingPeriod(current.completedAt, now());
    const skip = (row: AutomaticDeliveryDocument) => {
      row.status = "skipped"; row.reason = "Ordine non più utilizzabile per l’offerta.";
      row.phase = undefined; row.leaseUntil = null; row.key = null;
    };
    if (!eligible()) {
      await repository.transact("automation-delivery", found.id, found, row => { if (row.status === "pending") skip(row); });
      return;
    }
    if (now().getTime() >= Date.parse(found.scheduledAt) + 60000) {
      await repository.transact("automation-delivery", found.id, found, row => { if (row.status === "pending") row.scheduledAt = nextMarketingAt(now().toISOString(), row.timeZone, row.configuration.inactivitySendTime, true); }); return;
    }
    const consent = await preferences(found.storeId, found.customerId);
    let channel: "email" | "push" | null = null;
    for (const candidate of ["email", "push"] as const) {
      if (!consent.profiling || !consent[candidate] || found.attempted.includes(candidate)) continue;
      let available = false; try { available = await sender.available(found.storeId, found.customerId, candidate); } catch { available = false; }
      if (available) { channel = candidate; break; }
    }
    if (!channel) {
      await repository.transact("automation-delivery", found.id, found, row => {
        if (row.status !== "pending") return;
        row.reason = found.attempted.length ? "Invio rifiutato dai canali disponibili." : "Nessun canale promozionale disponibile o consentito.";
        row.status = found.attempted.length ? "failed" : "pending";
        if (!found.attempted.length) row.scheduledAt = nextMarketingAt(now().toISOString(), row.timeZone, row.configuration.inactivitySendTime, true);
      }); return;
    }
    const selected = channel;
    let claimed: AutomaticDeliveryDocument | null;
    try {
      claimed = await repository.transact("automation-delivery", found.id, found, row => {
        if (row.status !== "pending") return null;
        if (!eligible()) { skip(row); return null; }
        row.generation = (row.generation ?? 0) + 1;
        row.status = "uncertain"; row.key = `${row.id}:${selected}:${row.generation}`; row.attempted.push(selected); row.reason = "Assegnazione in corso.";
        row.phase = "assigning"; row.leaseUntil = new Date(now().getTime() + 60000).toISOString();
        return structuredClone(row);
      }, { storeId: found.storeId, customerId: found.customerId, profiling: true, channel: selected });
    } catch (error) { if (error instanceof EngagementConsentChangedError) return; throw error; }
    if (!claimed) return;
    try {
      const benefit = claimed.coupon ?? await coupons.assignAutomatic?.({ storeId: claimed.storeId, couponId: claimed.configuration.inactivityCouponId!, customerId: claimed.customerId,
        requestId: claimed.id, validityDays: claimed.configuration.inactivityValidityDays, expectedLastCompletedOrderId: claimed.orderId, channel: selected });
      if (!benefit) {
        await repository.transact("automation-delivery", claimed.id, claimed, row => {
          if (!ownsAssignment(row, claimed)) return;
          row.status = "pending"; row.reason = "Il coupon collegato non è attivo o valido."; row.key = null; row.attempted = [];
          row.phase = undefined; row.leaseUntil = null;
          row.scheduledAt = nextMarketingAt(now().toISOString(), row.timeZone, row.configuration.inactivitySendTime, true);
        }); return;
      }
      const admitted = await repository.transact("automation-delivery", claimed.id, claimed, row => {
        if (!ownsAssignment(row, claimed)) return false;
        row.coupon = benefit;
        if (!eligible()) { skip(row); return false; }
        row.phase = "sending"; row.leaseUntil = null; row.reason = "Esito da verificare."; return true;
      }, { storeId: claimed.storeId, customerId: claimed.customerId, profiling: true, channel: selected });
      if (!admitted) return;
      let outcome: "sent" | "rejected" | "uncertain";
      try { outcome = await sender.send({ storeId: claimed.storeId, customer: person, channel: selected, title: claimed.configuration.inactivityTitle,
        body: `${claimed.configuration.inactivityBody}\n\n${automaticCouponMessage(benefit, claimed.timeZone)}`, key: claimed.key! }); } catch { outcome = "uncertain"; }
      await repository.transact("automation-delivery", claimed.id, claimed, row => { if (row.key !== claimed.key || row.phase !== "sending" || row.generation !== claimed.generation) return; row.status = outcome === "sent" ? "sent" : outcome === "rejected" ? "pending" : "uncertain"; row.reason = outcome === "sent" ? null : outcome === "rejected" ? "Invio rifiutato." : "Esito da verificare."; });
      if (outcome === "rejected") await dispatch(await repository.read("automation-delivery", claimed.id, claimed));
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (code === "revision_conflict" || error instanceof EngagementConsentChangedError) {
        await repository.transact("automation-delivery", claimed.id, claimed, row => {
          if (!ownsAssignment(row, claimed)) return;
          row.status = code === "revision_conflict" ? "skipped" : "pending";
          row.reason = code === "revision_conflict" ? "Il cliente ha completato un nuovo ordine." : "Consenso promozionale revocato.";
          if (error instanceof EngagementConsentChangedError) {
            row.phase = undefined; row.leaseUntil = null; row.key = null; row.attempted = [];
            row.scheduledAt = nextMarketingAt(now().toISOString(), row.timeZone, row.configuration.inactivitySendTime, true);
          }
        }); return;
      }
      // Assignment may have committed. Keep stable request/key and reconcile rather than generating another benefit.
      await repository.transact("automation-delivery", claimed.id, claimed, row => { if (ownsAssignment(row, claimed)) row.reason = "Assegnazione da verificare."; });
    }
  }
  return {
    async run(storeId: string) {
      const configuration = await readAutomationConfiguration(repository, storeId);
      const { timeZone } = await directory.store(storeId);
      if (configuration.inactivityEnabled && coupons.lastCompleted && coupons.assignAutomatic) {
        const today = marketingLocalDate(now().toISOString(), timeZone);
        for (const order of await coupons.lastCompleted(storeId)) {
          if (!withinProfilingPeriod(order.completedAt, now())) continue;
          const consent = await preferences(storeId, order.customerId);
          if (!consent.profiling || !consent.email && !consent.push) continue;
          const date = marketingLocalDate(order.completedAt, timeZone);
          if ((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86400000 < configuration.inactivityDays) continue;
          const id = `inactivity:${createHash("sha256").update(JSON.stringify([storeId, order.customerId, order.orderId])).digest("hex")}`;
          const initial: AutomaticDeliveryDocument = { id, storeId, customerId: order.customerId, orderId: order.orderId, type: "inactivity", scheduledAt: marketingAdmissionAt(now().toISOString(), timeZone, configuration.inactivitySendTime), status: "pending", reason: null, configuration: structuredClone(configuration), timeZone, attempted: [], key: null, coupon: null };
          try {
            await repository.transact("automation-delivery", id, initial, row => { if (row.id !== id) throw new Error("Identità automazione non valida."); },
              { storeId, customerId: order.customerId, profiling: true, channel: "any", configurations: [{ kind: "automation-config", value: configuration }] });
          } catch (error) {
            if (error instanceof EngagementConsentChangedError || error && typeof error === "object" && "code" in error && error.code === "revision_conflict") continue;
            throw error;
          }
        }
      }
      for (const item of await repository.find<AutomaticDeliveryDocument>("automation-delivery", { storeId, type: "inactivity" })) await dispatch(item);
    },
    async next(storeId: string) {
      const configuration = await readAutomationConfiguration(repository, storeId);
      const { timeZone } = await directory.store(storeId);
      const next = nextMarketingAt(now().toISOString(), timeZone, configuration.inactivitySendTime, true);
      const deliveries = await repository.find<AutomaticDeliveryDocument>("automation-delivery", { storeId, type: "inactivity" });
      const pending = deliveries.flatMap(row => row.status === "pending" && Date.parse(row.scheduledAt) > now().getTime() ? [row.scheduledAt] : row.phase === "assigning" && row.leaseUntil && Date.parse(row.leaseUntil) > now().getTime() ? [row.leaseUntil] : []);
      return [...pending, next].sort()[0]!;
    }
  };
}
