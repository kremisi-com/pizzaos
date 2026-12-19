import { createHash, randomUUID } from "node:crypto";
import type { CustomerBirthdayCampaign, CustomerCampaign, CustomerCampaignChannel, CustomerCampaignDelivery, CustomerCampaignInput, CustomerCommunicationMutation, CustomerCommunicationPreferences, CustomerDirectoryEntry, IndividualActor } from "@pizzaos/domain";
import { OrderingError } from "../ordering-service";
import type { CampaignPromotionTarget, CustomerEngagementOptions, CustomerEngagementService } from "./contract";
import { EngagementConsentChangedError } from "./repository";
import { createReviewRequestService } from "./review-requests";
import { createInactivityService } from "./inactivity";
import { createCustomerOfMonthService } from "./customer-of-month";
import { readAutomationConfiguration, saveAutomationConfiguration, defaultAutomationConfiguration, automationConfigurationDocument } from "./automation-configuration";
import { nextMarketingAt } from "./marketing-calendar";
export { nextMarketingAt, marketingLocalDate } from "./marketing-calendar";
export { createReviewRequestOrderHook } from "./review-requests";
export type * from "./contract";
export { engagementSchemaSql, createMemoryEngagementRepository, createPostgresEngagementRepository } from "./repository";
export type { EngagementRepository, EngagementWriteGuard } from "./repository";
export { EngagementConsentChangedError } from "./repository";
export { registerCustomerEngagementRoutes } from "./http";
export { createCustomerDirectory } from "./directory";
export { createCustomerCouponGateway } from "./customer-coupons";
export { createCustomerOfMonthGateway, createCustomerOfMonthOrderingHooks } from "./customer-of-month-ordering";
export { createCustomerCampaignSender } from "./sender";
export { createCustomerEngagementAdmission } from "./admission";
export { registerCustomerEngagementExecutor } from "./registry";

interface PreferencesDocument { storeId: string; customerId: string; preferences: CustomerCommunicationPreferences; }
interface Delivery extends CustomerCampaignDelivery { attempted: ("email" | "push")[]; key: string | null; leaseUntil: string | null; assigned: boolean; }
interface CampaignDocument { storeId: string; campaign: CustomerCampaign | null; operator: IndividualActor | null; requestId: string | null; deliveries: Delivery[]; creationHash?: string; window?: { startsAt: string; endsAt: string }; birthdaySendTime?: string; birthdayDaysBefore?: number; promotion?: CampaignPromotionTarget; }
interface BirthdayDocument { storeId: string; configuration: CustomerBirthdayCampaign; operator: IndividualActor | null; schedulerAdmitted?: boolean; }
function fail(code: "invalid_input" | "revision_conflict" | "unauthorized" | "forbidden" | "not_found", message: string): never { throw new OrderingError(code, message); }
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const authenticated = (actor: IndividualActor | null): IndividualActor => { if (!actor) fail("unauthorized", "Accedi per continuare."); return actor; };
const preferenceKey = (storeId: string, customerId: string) => JSON.stringify([storeId, customerId]);
const emptyPreferences = (storeId: string, customerId: string): PreferencesDocument => ({ storeId, customerId, preferences: { email: false, push: false } });
const emptyCampaign = (storeId: string): CampaignDocument => ({ storeId, campaign: null, operator: null, requestId: null, deliveries: [] });
const emptyBirthday = (storeId: string): BirthdayDocument => ({ storeId, operator: null, configuration: { revision: 0, enabled: false, title: "", body: "", couponId: null, daysBefore: 0, daysAfter: 0 } });
function exact(value: unknown, required: string[], optional: string[] = []): asserts value is Record<string, unknown> { if (!object(value) || required.some(key => !Object.hasOwn(value, key)) || Object.keys(value).some(key => !required.includes(key) && !optional.includes(key))) fail("invalid_input", "Controlla i dati della campagna."); }
function identifier(value: unknown): asserts value is string { if (typeof value !== "string" || !value.trim() || value.length > 200 || ["__proto__", "constructor", "prototype"].includes(value)) fail("invalid_input", "Identificativo non valido."); }
function campaignInput(value: unknown): asserts value is CustomerCampaignInput {
  exact(value, ["title", "body", "customerIds", "couponId", "scheduledAt"], ["id", "revision", "requestId", "promotionId", "channels"]);
  if (value.promotionId != null) identifier(value.promotionId);
  if (Object.hasOwn(value, "promotionId") && value.promotionId === undefined) fail("invalid_input", "Seleziona una promozione valida.");
  if (Object.hasOwn(value, "channels") && (!Array.isArray(value.channels) || value.channels.length < 1 || value.channels.length > 2
    || value.channels.some(channel => channel !== "email" && channel !== "push") || new Set(value.channels).size !== value.channels.length)) {
    fail("invalid_input", "Seleziona almeno un canale valido.");
  }
  if (value.requestId !== undefined) identifier(value.requestId);
  if (typeof value.title !== "string" || !value.title.trim() || value.title.length > 120 || typeof value.body !== "string" || !value.body.trim() || value.body.length > 2000 || value.couponId !== null && typeof value.couponId !== "string" || value.scheduledAt !== null && (typeof value.scheduledAt !== "string" || !Number.isFinite(Date.parse(value.scheduledAt)))) fail("invalid_input", "Controlla titolo, testo e data della campagna.");
  if (value.customerIds !== null && (!Array.isArray(value.customerIds) || value.customerIds.length > 10000 || value.customerIds.some(id => typeof id !== "string" || !id) || new Set(value.customerIds).size !== value.customerIds.length)) fail("invalid_input", "Seleziona destinatari validi.");
  if ((value.id === undefined) !== (value.revision === undefined) || value.revision !== undefined && (!Number.isSafeInteger(value.revision) || Number(value.revision) < 0)) fail("invalid_input", "Revisione non valida.");
}
function communicationInput(value: unknown): CustomerCommunicationMutation {
  exact(value, [], ["email", "push"]); if (!Object.keys(value).length) fail("invalid_input", "Seleziona una preferenza.");
  for (const key of ["email", "push"] as const) {
    const field = value[key]; if (field === undefined) continue; exact(field, ["expected", "value"]);
    if (typeof field.expected !== "boolean" || typeof field.value !== "boolean") fail("invalid_input", "Preferenza non valida.");
  }
  return value as CustomerCommunicationMutation;
}
function delivery(customerId: string): Delivery { return { customerId, channel: null, status: "pending", attempted: [], key: null, leaseUntil: null, assigned: false }; }
const publicDelivery = ({ customerId, channel, status, reason }: Delivery): CustomerCampaignDelivery => ({ customerId, channel, status, ...(reason ? { reason } : {}) });
const campaignChannels = ["email", "push"] as const;
const invalidPromotion = () => fail("invalid_input", "La promozione deve essere pubblica e disponibile all’orario di invio.");
function localDate(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return ["year", "month", "day"].map(name => parts.find(part => part.type === name)?.value).join("-");
}
function localMidnight(date: string, timeZone: string): string {
  const target = Date.parse(`${date}T00:00:00Z`); let value = target;
  for (let i = 0; i < 3; i++) {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(value));
    const part = (key: string) => Number(parts.find(item => item.type === key)?.value);
    const represented = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
    value += target - represented;
  }
  return new Date(value).toISOString();
}
export function createCustomerEngagementService(options: CustomerEngagementOptions): CustomerEngagementService {
  const reviews = createReviewRequestService(options);
  const inactivity = createInactivityService(options);
  const monthly = createCustomerOfMonthService(options);
  const { repository, profiles, directory, coupons, sender } = options; const now = options.now ?? (() => new Date());
  async function preferences(customer: IndividualActor, storeId: string) {
    identifier(storeId); await directory.store(storeId);
    return (await repository.read("preferences", preferenceKey(storeId, customer.id), emptyPreferences(storeId, customer.id))).preferences;
  }
  async function operator(actor: IndividualActor | null, storeId: string) { const customer = authenticated(actor); await directory.authorize(customer, storeId); return customer; }
  async function linked(customerId: string, storeId: string) { if (!(await directory.customers(storeId)).some(item => item.id === customerId)) fail("forbidden", "Il cliente non appartiene a questa sede."); }
  async function entry(customer: IndividualActor, storeId: string): Promise<CustomerDirectoryEntry> { const profile = await profiles.get(customer); return { id: customer.id, name: profile.name, email: profile.email, phone: profile.phone, birthDate: profile.birthdayStores?.includes(storeId) ? profile.birthDate : null, communications: await preferences(customer, storeId) }; }
  async function recipients(storeId: string, campaign: CustomerCampaign): Promise<IndividualActor[]> {
    const list = await directory.customers(storeId);
    if (campaign.customerIds?.some(id => !list.some(customer => customer.id === id))) fail("forbidden", "Un destinatario non appartiene a questa sede.");
    return campaign.customerIds === null ? list : list.filter(customer => campaign.customerIds?.includes(customer.id));
  }
  async function channel(customer: IndividualActor, storeId: string, attempted: CustomerCampaignChannel[] = [], allowed: readonly CustomerCampaignChannel[] = campaignChannels) {
    const selected = await preferences(customer, storeId);
    for (const candidate of campaignChannels) if (allowed.includes(candidate) && selected[candidate] && !attempted.includes(candidate) && await sender.available(storeId, customer.id, candidate)) return candidate;
    return null;
  }
  const findPromotion = options.campaignPromotion ?? repository.campaignPromotion;
  async function campaignPromotion(storeId: string, promotionId: string, at: Date, guarded?: CampaignPromotionTarget | null) {
    return guarded === undefined ? await findPromotion?.(storeId, promotionId, at) ?? null : guarded;
  }
  async function readCampaign(storeId: string, id: string) { identifier(id); const document = await repository.read("campaign", id, emptyCampaign(storeId)); if (!document.campaign || document.storeId !== storeId) fail("not_found", "Campagna non trovata."); return document; }
  async function inBirthdayWindow(row: CampaignDocument, date: string) {
    if (!row.window || row.birthdayDaysBefore === undefined) return false;
    const instant = now().toISOString();
    if (instant < row.window.startsAt || instant >= row.window.endsAt) return false;
    const { timeZone } = await directory.store(row.storeId);
    const start = localDate(new Date(row.window.startsAt), timeZone);
    const anniversary = new Date(Date.parse(start + "T00:00:00Z") + row.birthdayDaysBefore * 86400000);
    const day = anniversary.toISOString().slice(5,10);
    if (date === "29/02" && new Date(Date.UTC(anniversary.getUTCFullYear(),1,29)).getUTCMonth() !== 1) return day === "02-28";
    return day === date.split("/").reverse().join("-");
  }
  async function dispatchOne(storeId: string, id: string, customerId: string): Promise<void> {
    const document = await readCampaign(storeId, id); const item = document.deliveries.find(row => row.customerId === customerId);
    if (!item || ["sent", "skipped", "failed"].includes(item.status) || item.leaseUntil && Date.parse(item.leaseUntil) > now().getTime()) return;
    const { campaign, operator } = document;
    if (!campaign || !operator) return;
    const customer = await directory.customer(customerId);
    if (!customer) return;
    let result: "sent" | "rejected" | "uncertain" | null = null;
    if (item.status === "uncertain" && item.key) { try { result = await sender.reconcile(item.key); } catch { result = "uncertain"; } }
    if (result === "uncertain") return;
    if (result === "sent" || result === "rejected") {
      const confirmed = result;
      await repository.transact("campaign", id, emptyCampaign(storeId), row => {
        const target = row.deliveries.find(value => value.customerId === customerId);
        if (target?.status !== "uncertain" || target.key !== item.key) return;
        target.status = confirmed === "sent" ? "sent" : "pending";
        target.leaseUntil = null;
      });
      if (confirmed === "rejected") await dispatchOne(storeId, id, customerId);
      return;
    }
    if (item.status !== "pending") return;
    const next = await channel(customer, storeId, item.attempted, campaign.channels);
    async function skip(status: "failed" | "skipped") {
      await repository.transact("campaign", id, emptyCampaign(storeId), row => {
        const target = row.deliveries.find(value => value.customerId === customerId);
        if (target?.status === "pending" && target.key === item?.key) target.status = status;
      });
    }
    const birthDate = document.birthdaySendTime ? (await profiles.get(customer)).birthDate : null;
    const birthdayAllowed = async () => {
      if (!document.birthdaySendTime) return true;
      const profile = await profiles.get(customer);
      return birthDate && profile.birthDate === birthDate && profile.birthdayStores?.includes(storeId) && await inBirthdayWindow(document, birthDate);
    };
    if (!await birthdayAllowed()) { await skip("skipped"); return; }
    if (!next) { await skip(item.attempted.length ? "failed" : "skipped"); return; }
    const promotionId = campaign.promotionId;
    let claimed: { key: string; assigned: boolean } | null;
    try {
      if (promotionId) await directory.authorize(operator, storeId);
      claimed = await repository.transact("campaign", id, emptyCampaign(storeId), async (row, guardedPromotion) => {
        const target = row.deliveries.find(value => value.customerId === customerId);
        if (target?.status !== "pending" || target.key !== item.key) return null;
        if (promotionId) {
          const current = await campaignPromotion(storeId, promotionId, now(), guardedPromotion);
          if (!row.promotion || !current || current.destinationKey !== row.promotion.destinationKey || current.url !== row.promotion.url) {
            target.status = "skipped";
            target.reason = "promotion_unavailable";
            return null;
          }
        }
        const key = `campaign:${id}:${customerId}:${next}`;
        target.channel = next; target.key = key; target.status = "uncertain";
        target.leaseUntil = new Date(now().getTime() + 60000).toISOString(); target.attempted.push(next);
        return { key, assigned: target.assigned };
      }, { storeId, operator, customerId, channel: next, birthday: birthDate ?? undefined, ...(promotionId ? { promotion: { id: promotionId, at: now } } : {}) });
    } catch (error) {
      if (!(error instanceof EngagementConsentChangedError) && !(promotionId && error instanceof OrderingError && error.code === "forbidden")) throw error;
      await skip("skipped");
      return;
    }
    if (!claimed) return;
    if (campaign.couponId && !claimed.assigned) {
      try {
        await coupons.assign(operator, storeId, campaign.couponId, customerId, `campaign:${id}:${customerId}`, document.window, birthDate ?? undefined);
        await repository.transact("campaign", id, emptyCampaign(storeId), row => { const target = row.deliveries.find(value => value.customerId === customerId); if (target) target.assigned = true; });
      } catch (error) {
        await repository.transact("campaign", id, emptyCampaign(storeId), row => { const target = row.deliveries.find(value => value.customerId === customerId); if (target) { target.status = "pending"; target.leaseUntil = null; target.attempted = target.attempted.filter(value => value !== next); } }); throw error;
      }
    }
    if (!await birthdayAllowed() || !(await preferences(customer, storeId))[next]) {
      await repository.transact("campaign", id, emptyCampaign(storeId), row => {
        const target = row.deliveries.find(value => value.customerId === customerId);
        if (target?.status === "uncertain" && target.key === claimed.key) {
          target.status = "skipped"; target.leaseUntil = null;
        }
      });
      return;
    }
    try {
      result = await sender.send({ storeId, customer, channel: next, title: campaign.title, body: campaign.body, key: claimed.key,
        ...(promotionId && document.promotion ? { promotion: { id: promotionId, url: document.promotion.url } } : {}) });
    } catch { result = "uncertain"; }
    await repository.transact("campaign", id, emptyCampaign(storeId), row => { const target = row.deliveries.find(value => value.customerId === customerId); if (target?.status === "uncertain" && target.key === claimed.key) { target.status = result === "sent" ? "sent" : result === "rejected" ? "pending" : "uncertain"; target.leaseUntil = null; } });
    if (result === "rejected") await dispatchOne(storeId, id, customerId);
  }
  const service: CustomerEngagementService = {
    async customerOfMonth(actor, storeId) {
      await operator(actor, storeId);
      return monthly.configuration(storeId);
    },
    async saveCustomerOfMonth(actor, storeId, input) {
      const authorized = await operator(actor, storeId);
      const { timeZone } = await directory.store(storeId);
      return monthly.save(authorized, storeId, input, timeZone);
    },
    async customerOfMonthResults(actor, storeId) {
      await operator(actor, storeId);
      return monthly.results(storeId);
    },
    runCustomerOfMonth: storeId => monthly.run(storeId),
    nextCustomerOfMonthRun: (storeId, generation) => monthly.next(storeId, generation),
    async automation(actor, storeId) { await operator(actor, storeId); return readAutomationConfiguration(repository, storeId); },
    async saveAutomation(actor, storeId, input) { const admin = await operator(actor, storeId); const { timeZone } = await directory.store(storeId); return saveAutomationConfiguration(repository, admin, storeId, input, options.admit, now(), timeZone); },
    async automationDeliveries(actor, storeId) {
      await operator(actor, storeId);
      const rows = await repository.find<import("./inactivity").AutomaticDeliveryDocument>("automation-delivery", { storeId });
      const birthday = (await repository.find<CampaignDocument>("campaign", { storeId })).filter(row => row.birthdaySendTime && row.campaign);
      const reviews = await repository.find<{ storeId: string; customerId: string; history?: import("@pizzaos/domain").CustomerMarketingAutomationDelivery[]; pending: { id: string; dueAt: string; status: "pending" | "uncertain" } | null }>("review-customer", { storeId });
      return [...rows.map(({ id, customerId, type, scheduledAt, status, reason }) => ({ id, customerId, type, scheduledAt, status, reason })),
        ...birthday.flatMap(row => row.deliveries.map(item => ({ id: row.campaign!.id, customerId: item.customerId, type: "birthday" as const, scheduledAt: row.campaign!.scheduledAt ?? row.window!.startsAt, status: item.status === "eligible" ? "pending" as const : item.status, reason: null }))),
        ...reviews.flatMap(row => [...(row.history ?? []), ...(row.pending ? [{ id: row.pending.id, customerId: row.customerId, type: "review" as const, scheduledAt: row.pending.dueAt, status: row.pending.status, reason: row.pending.status === "uncertain" ? "Esito da verificare." : null }] : [])])];
    },
    runInactivity: storeId => inactivity.run(storeId),
    nextInactivityRun: storeId => inactivity.next(storeId),
    async wakeInactivity(storeId, wakeId) {
      const expected = Number(wakeId.slice("@inactivity-wake:".length));
      if (!Number.isSafeInteger(expected) || expected < 1) return true;
      const document = await repository.read("automation-config", storeId, automationConfigurationDocument(storeId));
      if ((document.wakeGeneration ?? 0) < expected) return false;
      if (document.wakeGeneration === expected && document.configuration.inactivityEnabled) await inactivity.run(storeId);
      return true;
    },
    reviewRequest: (actor, storeId) => reviews.configuration(actor, storeId),
    saveReviewRequest: (actor, storeId, input) => reviews.saveConfiguration(actor, storeId, input),
    runReviewRequest: (storeId, requestId) => reviews.dispatch(storeId, requestId),
    preferences: async (actor, storeId) => preferences(authenticated(actor), storeId),
    async savePreferences(actor: IndividualActor | null, storeId: string, raw: CustomerCommunicationMutation) {
      const customer = authenticated(actor); await directory.store(storeId);
      const input = communicationInput(raw);
      const saved = await repository.transact("preferences", preferenceKey(storeId, customer.id), emptyPreferences(storeId, customer.id), document => {
        for (const key of ["email", "push"] as const) if (input[key]) {
          if (document.preferences[key] !== input[key].expected && document.preferences[key] !== input[key].value) fail("revision_conflict", "La preferenza è cambiata altrove.");
          document.preferences[key] = input[key].value;
        }
        return structuredClone(document.preferences);
      });
      if (saved.email || saved.push) await service.runBirthdays(storeId);
      return saved;
    },
    async coupons(actor, storeId) { const customer = authenticated(actor); await directory.store(storeId); await service.runBirthdays(storeId); return coupons.list(customer, storeId); },
    async customers(actor, storeId) { await operator(actor, storeId); return Promise.all((await directory.customers(storeId)).map(customer => entry(customer, storeId))); },
    async correctBirthDate(actor, storeId, customerId, input) { const admin = await operator(actor, storeId); await linked(customerId, storeId); await profiles.correctBirthDate(admin, storeId, customerId, input); const customer = await directory.customer(customerId); if (!customer) fail("not_found", "Cliente non trovato."); return entry(customer, storeId); },
    async assignCoupon(actor, storeId, couponId, customerId, requestId) { const admin = await operator(actor, storeId); identifier(requestId); identifier(couponId); identifier(customerId); await linked(customerId, storeId); await coupons.assign(admin, storeId, couponId, customerId, requestId); },
    async campaigns(actor, storeId) { await operator(actor, storeId); return (await repository.find<CampaignDocument>("campaign", { storeId })).filter(item => item.campaign).map(item => structuredClone(item.campaign as CustomerCampaign)); },
    async saveCampaign(actor, storeId, input) {
      const admin = await operator(actor, storeId); campaignInput(input);
      const id = input.id ?? (input.requestId ? `manual-${createHash("sha256").update(JSON.stringify([admin.id, storeId, input.requestId])).digest("hex")}` : randomUUID());
      const fields = { title: input.title, body: input.body, customerIds: input.customerIds, couponId: input.couponId, scheduledAt: input.scheduledAt };
      const selectedChannels = input.channels && campaignChannels.filter(channel => input.channels?.includes(channel));
      return repository.transact("campaign", id, emptyCampaign(storeId), async document => {
        await directory.authorize(admin, storeId);
        if (document.storeId !== storeId) fail("not_found", "Campagna non trovata.");
        const old = document.campaign;
        const promotionId = input.promotionId === undefined ? (input.id ? old?.promotionId : undefined) : input.promotionId;
        const channels = selectedChannels ?? (input.id ? old?.channels : undefined);
        if (promotionId && !channels?.length) fail("invalid_input", "Seleziona i canali per la promozione.");
        const content = { ...fields, ...(promotionId ? { promotionId } : {}), ...(channels ? { channels } : {}) };
        const creationHash = createHash("sha256").update(JSON.stringify(content)).digest("hex");
        if (!input.id && input.requestId && old) {
          if (document.creationHash !== creationHash) fail("revision_conflict", "La richiesta di creazione è già associata a una bozza diversa.");
          return structuredClone(old);
        }
        if (input.id && !old) fail("not_found", "Campagna non trovata.");
        if (old && old.status === "draft" && JSON.stringify({ title: old.title, body: old.body, customerIds: old.customerIds, couponId: old.couponId, scheduledAt: old.scheduledAt,
          ...(old.promotionId ? { promotionId: old.promotionId } : {}), ...(old.channels ? { channels: old.channels } : {}) }) === JSON.stringify(content)) return structuredClone(old);
        if (old && (old.revision !== input.revision || old.status !== "draft")) fail("revision_conflict", "La campagna è cambiata o è già confermata.");
        const campaign: CustomerCampaign = { ...structuredClone(content), id, revision: old ? old.revision + 1 : 0, status: "draft" };
        await recipients(storeId, campaign); document.campaign = campaign; document.operator = admin; document.creationHash ??= creationHash; return structuredClone(campaign);
      }, { storeId, operator: admin });
    },
    async preview(actor, storeId, id) {
      await operator(actor, storeId); const document = await readCampaign(storeId, id);
      if (document.deliveries.length) return document.deliveries.map(publicDelivery);
      const campaign = document.campaign as CustomerCampaign;
      if (campaign.status !== "draft") return [];
      if (campaign.promotionId && !await campaignPromotion(storeId, campaign.promotionId, campaign.scheduledAt ? new Date(campaign.scheduledAt) : now())) invalidPromotion();
      return Promise.all((await recipients(storeId, campaign)).map(async customer => {
        const selected = await channel(customer, storeId, [], campaign.channels);
        return { customerId: customer.id, channel: selected, status: selected ? "eligible" as const : "skipped" as const };
      }));
    },
    async send(actor, storeId, id, revision, requestId) {
      const admin = await operator(actor, storeId); identifier(requestId);
      if (!Number.isSafeInteger(revision) || revision < 0) fail("invalid_input", "Revisione non valida.");
      const draft = (await readCampaign(storeId, id)).campaign;
      const at = draft?.scheduledAt ? new Date(draft.scheduledAt) : now();
      const effectiveSendTime = () => new Date(Math.max(at.getTime(), now().getTime()));
      const promotion = draft?.promotionId ? { id: draft.promotionId, at: effectiveSendTime } : undefined;
      return repository.transact("campaign", id, emptyCampaign(storeId), async (document, guardedPromotion) => {
        const campaign = document.campaign;
        if (!campaign || document.storeId !== storeId) fail("not_found", "Campagna non trovata.");
        if (document.requestId === requestId) return structuredClone(campaign);
        if (campaign.status !== "draft" || campaign.revision !== revision) fail("revision_conflict", "La campagna è cambiata.");
        if (campaign.promotionId) {
          if (campaign.promotionId !== promotion?.id) fail("revision_conflict", "La campagna è cambiata.");
          const target = await campaignPromotion(storeId, campaign.promotionId, effectiveSendTime(), guardedPromotion);
          if (!target) return invalidPromotion();
          document.promotion = target;
        }
        const list = await recipients(storeId, campaign);
        await options.admit(storeId, id, at.toISOString());
        document.operator = admin; document.requestId = requestId; document.deliveries = list.map(customer => delivery(customer.id));
        campaign.status = "scheduled"; campaign.revision++; return structuredClone(campaign);
      }, { storeId, operator: admin, promotion });
    },
    async birthday(actor, storeId) { await operator(actor, storeId); return (await repository.read("birthday", storeId, emptyBirthday(storeId))).configuration; },
    async reconcile(actor, storeId, id) {
      const admin = await operator(actor, storeId); await readCampaign(storeId, id);
      await repository.transact("campaign", id, emptyCampaign(storeId), row => { row.operator = admin; }, { storeId, operator: admin });
      await service.dispatch(storeId, id);
    },
    async saveBirthday(actor, storeId, input) {
      const admin = await operator(actor, storeId);
      exact(input, ["revision", "enabled", "title", "body", "couponId", "daysBefore", "daysAfter"]);
      if (typeof input.enabled !== "boolean" || !Number.isSafeInteger(input.revision) || !Number.isInteger(input.daysBefore) || input.daysBefore < 0 || input.daysBefore > 365 || !Number.isInteger(input.daysAfter) || input.daysAfter < 0 || input.daysAfter > 365 || typeof input.title !== "string" || input.title.length > 120 || typeof input.body !== "string" || input.body.length > 2000 || input.enabled && (!input.title.trim() || !input.body.trim() || !input.couponId)) fail("invalid_input", "Controlla la campagna di compleanno.");
      const saved = await repository.transact("birthday", storeId, emptyBirthday(storeId), async document => {
        if (input.enabled === document.configuration.enabled && input.title === document.configuration.title && input.body === document.configuration.body && input.couponId === document.configuration.couponId && input.daysBefore === document.configuration.daysBefore && input.daysAfter === document.configuration.daysAfter) return structuredClone(document.configuration);
        if (input.revision !== document.configuration.revision) fail("revision_conflict", "La campagna di compleanno è cambiata.");
        if (input.enabled && !document.schedulerAdmitted) { await options.admit(storeId, "@birthdays", now().toISOString()); document.schedulerAdmitted = true; }
        document.configuration = { ...structuredClone(input), revision: input.revision + 1 }; document.operator = admin; return structuredClone(document.configuration);
      }, { storeId, operator: admin }); return saved;
    },
    async dispatch(storeId, id) {
      const document = await readCampaign(storeId, id); const campaign = document.campaign;
      if (!campaign || campaign.status === "draft" || campaign.status === "cancelled" || campaign.status === "completed" || campaign.scheduledAt && Date.parse(campaign.scheduledAt) > now().getTime()) return;
      if (document.birthdaySendTime && document.window && campaign.scheduledAt && document.deliveries.every(item => item.status !== "uncertain") && now().getTime() >= Date.parse(campaign.scheduledAt) + 60000) {
        const { timeZone } = await directory.store(storeId);
        const next = nextMarketingAt(now().toISOString(), timeZone, document.birthdaySendTime, true);
        await repository.transact("campaign", id, emptyCampaign(storeId), async row => {
          if (!row.campaign || row.campaign.status === "completed") return;
          if (next >= document.window!.endsAt) { row.campaign.status = "completed"; for (const target of row.deliveries) if (target.status === "pending") target.status = "skipped"; }
          else { row.campaign.scheduledAt = next; await options.admit(storeId, id, next); }
        }); return;
      }
      for (const target of document.deliveries) await dispatchOne(storeId, id, target.customerId);
      await repository.transact("campaign", id, emptyCampaign(storeId), row => { if (row.campaign) row.campaign.status = row.deliveries.every(item => ["sent", "skipped", "failed"].includes(item.status)) ? "completed" : "sending"; });
    },
    async runBirthdays(storeId) {
      const document = await repository.read("birthday", storeId, emptyBirthday(storeId)); const config = document.configuration;
      if (!config.enabled || !config.couponId || !document.operator) return;
      await directory.authorize(document.operator, storeId);
      const { timeZone } = await directory.store(storeId); const today = localDate(now(), timeZone); const currentYear = Number(today.slice(0, 4));
      const automation = await readAutomationConfiguration(repository, storeId);
      for (const customer of await directory.customers(storeId)) {
        const preference = await preferences(customer, storeId); if (!preference.email && !preference.push) continue;
        const profile = await profiles.get(customer); if (!profile.birthDate || !profile.birthdayStores?.includes(storeId)) continue;
        const dayMonth = profile.birthDate.split("/").reverse().join("-");
        for (const year of [currentYear - 1, currentYear, currentYear + 1]) {
          const monthDay = dayMonth === "02-29" && new Date(Date.UTC(year, 1, 29)).getUTCMonth() !== 1 ? "02-28" : dayMonth;
          const birthday = Date.parse(`${year}-${monthDay}T00:00:00Z`);
          const startDate = new Date(birthday - config.daysBefore * 86400000).toISOString().slice(0, 10);
          const afterDate = new Date(birthday + (config.daysAfter + 1) * 86400000).toISOString().slice(0, 10);
          if (today < startDate || today >= afterDate) continue;
          const id = `birthday:${createHash("sha256").update(JSON.stringify([storeId, customer.id, year])).digest("hex")}`;
          try { await repository.transact("campaign", id, emptyCampaign(storeId), async row => {
            if (row.campaign) return;
            const scheduledAt = nextMarketingAt(now().toISOString(), timeZone, automation.birthdaySendTime);
            row.campaign = { id, revision: 0, title: config.title, body: config.body, customerIds: [customer.id], couponId: config.couponId, scheduledAt, status: "scheduled" };
            row.birthdaySendTime = automation.birthdaySendTime; row.birthdayDaysBefore = config.daysBefore;
            row.operator = document.operator; row.requestId = id; row.window = { startsAt: localMidnight(startDate, timeZone), endsAt: localMidnight(afterDate, timeZone) }; row.deliveries = [delivery(customer.id)];
            await options.admit(storeId, id, scheduledAt);
          }, { storeId, operator: document.operator, customerId: customer.id, channel: "any", birthday: profile.birthDate, configurations: [{ kind: "birthday", value: config }, { kind: "automation-config", value: automation, initial: defaultAutomationConfiguration() }] }); }
          catch (error) { if (error instanceof EngagementConsentChangedError || error && typeof error === "object" && "code" in error && error.code === "revision_conflict") continue; throw error; }
          const created = await readCampaign(storeId, id);
          if (created.deliveries.some(item => !item.assigned)) {
            const current = await profiles.get(customer);
            const allowed = await preferences(customer, storeId);
            if (!await inBirthdayWindow(created, profile.birthDate) || current.birthDate !== profile.birthDate || !current.birthdayStores?.includes(storeId) || !(allowed.email || allowed.push)) continue;
            try {
              await coupons.assign(created.operator!, storeId, created.campaign!.couponId!, customer.id, `campaign:${id}:${customer.id}`, created.window, profile.birthDate);
            } catch (error) {
              if (error instanceof EngagementConsentChangedError) continue;
              throw error;
            }
            await repository.transact("campaign", id, emptyCampaign(storeId), row => { for (const target of row.deliveries) target.assigned = true; });
          }
          if (created.campaign?.scheduledAt && created.window && created.campaign.scheduledAt >= created.window.endsAt) {
            await repository.transact("campaign", id, emptyCampaign(storeId), row => { if (row.campaign) row.campaign.status = "completed"; for (const target of row.deliveries) if (target.status === "pending") target.status = "skipped"; });
          }
          await service.dispatch(storeId, id);
        }
      }
    },
    async nextBirthdayRun(storeId) {
      const { timeZone } = await directory.store(storeId);
      const today = localDate(now(), timeZone);
      const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
      return localMidnight(tomorrow, timeZone);
    },
    async customerProfileChanged(customerId) {
      const enrolled = (await repository.find<PreferencesDocument>("preferences", { customerId })).filter(item => item.preferences.email || item.preferences.push);
      for (const storeId of new Set(enrolled.map(item => item.storeId))) await service.runBirthdays(storeId);
    }
  };
  return service;
}
