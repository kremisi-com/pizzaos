import type { CustomerMarketingAutomationConfiguration, CustomerMarketingAutomationMutation, IndividualActor } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
import type { EngagementRepository } from "./repository";
import { validMarketingTime } from "./marketing-calendar";
import { marketingAdmissionAt } from "./marketing-calendar";

export interface AutomationConfigurationDocument { storeId: string; configuration: CustomerMarketingAutomationConfiguration; schedulerAdmitted: boolean; wakeGeneration?: number; }
export const defaultAutomationConfiguration = (): CustomerMarketingAutomationConfiguration => ({
  inactivityEnabled: false, inactivityDays: 30, inactivityCouponId: null, inactivityTitle: "", inactivityBody: "",
  inactivityValidityDays: 14, inactivitySendTime: "10:00", reviewCouponEnabled: false, reviewCouponId: null,
  reviewValidityDays: 14, reviewSendTime: "10:00", birthdaySendTime: "10:00"
});
export const automationConfigurationDocument = (storeId: string): AutomationConfigurationDocument => ({ storeId, configuration: defaultAutomationConfiguration(), schedulerAdmitted: false });
export async function readAutomationConfiguration(repository: EngagementRepository, storeId: string) {
  return (await repository.read("automation-config", storeId, automationConfigurationDocument(storeId))).configuration;
}
export async function saveAutomationConfiguration(repository: EngagementRepository, actor: IndividualActor, storeId: string,
  input: CustomerMarketingAutomationMutation, admit: (storeId: string, id: string, at: string) => Promise<void>, now: Date, timeZone = "Europe/Rome") {
  const defaults = defaultAutomationConfiguration();
  const invalid = () => { throw new OrderingError("invalid_input", "Controlla le impostazioni delle promozioni automatiche."); };
  if (!input || typeof input !== "object" || Array.isArray(input) || !Object.keys(input).length) invalid();
  for (const [key, change] of Object.entries(input)) {
    if (!Object.hasOwn(defaults, key) || !change || typeof change !== "object" || Array.isArray(change)
      || Object.keys(change).length !== 2 || !Object.hasOwn(change, "expected") || !Object.hasOwn(change, "value")) invalid();
    for (const candidate of [change.expected, change.value]) {
      if (key.endsWith("Enabled") ? typeof candidate !== "boolean"
        : key.endsWith("SendTime") ? !validMarketingTime(candidate)
        : key.endsWith("ValidityDays") ? !Number.isSafeInteger(candidate) || Number(candidate) <= 0 || !Number.isFinite(now.getTime() + Number(candidate) * 86400000) || now.getTime() + Number(candidate) * 86400000 > 8640000000000000
        : key === "inactivityDays" ? ![30, 60, 90].includes(Number(candidate)) || typeof candidate !== "number"
        : key.endsWith("CouponId") ? candidate !== null && (typeof candidate !== "string" || !candidate.trim() || candidate.length > 200)
        : typeof candidate !== "string" || candidate.length > (key.endsWith("Title") ? 120 : 2000)) invalid();
    }
  }
  return repository.transact("automation-config", storeId, automationConfigurationDocument(storeId), async document => {
    const next = { ...document.configuration };
    for (const key of Object.keys(input) as (keyof CustomerMarketingAutomationConfiguration)[]) {
      const change = input[key]; if (!change) continue;
      if (document.configuration[key] !== change.expected && document.configuration[key] !== change.value) throw new OrderingError("revision_conflict", "Le impostazioni sono cambiate altrove.");
      Object.assign(next, { [key]: change.value });
    }
    if (next.inactivityEnabled && (!next.inactivityCouponId || !next.inactivityTitle.trim() || !next.inactivityBody.trim()) || next.reviewCouponEnabled && !next.reviewCouponId) invalid();
    if ((Object.keys(defaults) as (keyof CustomerMarketingAutomationConfiguration)[]).every(key => document.configuration[key] === next[key])) return structuredClone(document.configuration);
    const changedSchedule = next.inactivityEnabled !== document.configuration.inactivityEnabled || next.inactivitySendTime !== document.configuration.inactivitySendTime;
    if (changedSchedule) document.wakeGeneration = (document.wakeGeneration ?? 0) + 1;
    if (next.inactivityEnabled && !document.schedulerAdmitted) { await admit(storeId, "@inactivity", now.toISOString()); document.schedulerAdmitted = true; }
    else if (next.inactivityEnabled && changedSchedule) await admit(storeId, `@inactivity-wake:${document.wakeGeneration}`, marketingAdmissionAt(now.toISOString(), timeZone, next.inactivitySendTime));
    document.configuration = next; return structuredClone(next);
  }, { storeId, operator: actor });
}
