import { createHash } from "node:crypto";
import type { CustomerReviewRequestConfiguration, CustomerReviewRequestMutation, IndividualActor } from "@pizzaos/domain";
import type { CustomerCampaignSender, CustomerDirectory } from "../contract";
import type { EngagementRepository } from "../repository";
import { EngagementConsentChangedError } from "../repository";
import { OrderingError } from "../../ordering-service";

export interface ReviewOrderCompletion {
  orderId: string; storeId: string; customerId: string;
  customerName: string; storeName: string; timeZone: string; completedAt: string;
}
export interface ReviewRequestOptions {
  repository: EngagementRepository; directory: CustomerDirectory; sender: CustomerCampaignSender;
  admit(storeId: string, requestId: string, at: string): Promise<void>;
  now?: () => Date;
}
export interface ReviewRequestService {
  configuration(actor: IndividualActor | null, storeId: string): Promise<CustomerReviewRequestConfiguration>;
  saveConfiguration(actor: IndividualActor | null, storeId: string, input: CustomerReviewRequestMutation): Promise<CustomerReviewRequestConfiguration>;
  completed(input: ReviewOrderCompletion): Promise<boolean>;
  dispatch(storeId: string, requestId: string): Promise<string | null>;
}
interface ConfigurationDocument { storeId: string; configuration: CustomerReviewRequestConfiguration; }
interface Request extends ReviewOrderCompletion {
  id: string; googleReviewUrl: string; dueAt: string; status: "pending" | "uncertain";
  attempt: number; key: string | null;
}
interface CustomerDocument {
  storeId: string; customerId: string; requestId: string | null; pending: Request | null;
  lastSentAt: string | null; lastOrderId: string | null;
}
const configuration = (storeId: string): ConfigurationDocument => ({ storeId, configuration: { enabled: false, googleReviewUrl: null } });
const customer = (storeId: string, customerId: string): CustomerDocument => ({ storeId, customerId, requestId: null, pending: null, lastSentAt: null, lastOrderId: null });
const accountKey = (storeId: string, customerId: string) => JSON.stringify([storeId, customerId]);
const COOLDOWN = 180 * 86400000;
function invalid(): never { throw new OrderingError("invalid_input", "Controlla le impostazioni della richiesta recensione."); }
function identifier(value: string) { if (typeof value !== "string" || !value.trim() || value.length > 200) invalid(); }
function url(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string" || !value || value.length > 2048 || value.trim() !== value) return false;
  try { const parsed = new URL(value); return parsed.protocol === "https:" && Boolean(parsed.hostname) && !parsed.username && !parsed.password; } catch { return false; }
}
function mutation(input: CustomerReviewRequestMutation): void {
  if (!input || typeof input !== "object" || Array.isArray(input) || !Object.keys(input).length || Object.keys(input).some(key => key !== "enabled" && key !== "googleReviewUrl")) invalid();
  for (const key of ["enabled", "googleReviewUrl"] as const) {
    if (!Object.hasOwn(input, key)) continue;
    const change = input[key];
    if (!change || typeof change !== "object" || Array.isArray(change) || Object.keys(change).length !== 2 || !Object.hasOwn(change, "expected") || !Object.hasOwn(change, "value")) invalid();
    if (key === "enabled" ? typeof change.expected !== "boolean" || typeof change.value !== "boolean" : !url(change.expected) || !url(change.value)) invalid();
  }
}
/** Next calendar day's local 10:00, including daylight-saving changes. */
export function nextReviewRequestAt(completedAt: string, timeZone: string): string {
  const date = new Date(completedAt); if (!Number.isFinite(date.getTime())) invalid();
  const formatter = new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const parts = formatter.formatToParts(date);
  const value = (name: string) => Number(parts.find(part => part.type === name)?.value);
  const target = Date.UTC(value("year"), value("month") - 1, value("day") + 1, 10);
  let instant = target;
  for (let iteration = 0; iteration < 4; iteration++) {
    const represented = formatter.formatToParts(new Date(instant));
    const part = (name: string) => Number(represented.find(item => item.type === name)?.value);
    instant += target - Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second"));
  }
  return new Date(instant).toISOString();
}
function clear(document: CustomerDocument) { document.pending = null; document.requestId = null; }

/** Server-only owner. completed() must participate in the originating order transaction. */
export function createReviewRequestService(options: ReviewRequestOptions): ReviewRequestService {
  const { repository, directory, sender } = options;
  const now = options.now ?? (() => new Date());
  async function operator(actor: IndividualActor | null, storeId: string): Promise<IndividualActor> {
    if (!actor) throw new OrderingError("unauthorized", "Accedi per continuare.");
    identifier(storeId); await directory.authorize(actor, storeId); return actor;
  }
  async function reschedule(document: CustomerDocument, request: Request): Promise<string> {
    request.status = "pending"; request.key = null;
    request.dueAt = nextReviewRequestAt(now().toISOString(), request.timeZone);
    document.pending = request; return request.dueAt;
  }
  const service: ReviewRequestService = {
    async configuration(actor, storeId) {
      await operator(actor, storeId);
      return (await repository.read("review-config", storeId, configuration(storeId))).configuration;
    },
    async saveConfiguration(actor, storeId, input) {
      const owner = await operator(actor, storeId); mutation(input);
      return repository.transact("review-config", storeId, configuration(storeId), document => {
        const next = { ...document.configuration };
        for (const key of ["enabled", "googleReviewUrl"] as const) {
          const change = input[key]; if (!change) continue;
          if (document.configuration[key] !== change.expected && document.configuration[key] !== change.value) throw new OrderingError("revision_conflict", "Le impostazioni sono cambiate altrove.");
          if (key === "enabled" && input.enabled) next.enabled = input.enabled.value;
          if (key === "googleReviewUrl" && input.googleReviewUrl) next.googleReviewUrl = input.googleReviewUrl.value;
        }
        if (next.enabled && !next.googleReviewUrl) invalid();
        document.configuration = next; return structuredClone(next);
      }, { storeId, operator: owner });
    },
    async completed(input) {
      for (const id of [input.storeId, input.customerId, input.orderId]) identifier(id);
      const config = (await repository.read("review-config", input.storeId, configuration(input.storeId))).configuration;
      if (!config.enabled || !config.googleReviewUrl) return false;
      const dueAt = nextReviewRequestAt(input.completedAt, input.timeZone);
      try {
        return await repository.transact("review-customer", accountKey(input.storeId, input.customerId), customer(input.storeId, input.customerId), async document => {
          if (document.pending || document.lastOrderId === input.orderId || document.lastSentAt && Date.parse(input.completedAt) - Date.parse(document.lastSentAt) < COOLDOWN) return false;
          const id = `@review:${createHash("sha256").update(JSON.stringify([input.storeId, input.customerId, input.orderId])).digest("hex")}`;
          document.pending = { ...input, id, googleReviewUrl: config.googleReviewUrl!, dueAt, status: "pending", attempt: 0, key: null };
          document.requestId = id; document.lastOrderId = input.orderId;
          await options.admit(input.storeId, id, dueAt); return true;
        }, { storeId: input.storeId, customerId: input.customerId, channel: "email" });
      } catch (error) { if (error instanceof EngagementConsentChangedError) return false; throw error; }
    },
    async dispatch(storeId, requestId) {
      const [found] = await repository.find<CustomerDocument>("review-customer", { storeId, requestId });
      if (!found?.pending) return null;
      const key = accountKey(storeId, found.customerId);
      const initial = customer(storeId, found.customerId);
      if (found.pending.status === "uncertain" && found.pending.key) {
        let outcome: "sent" | "rejected" | "uncertain";
        try { outcome = await sender.reconcile(found.pending.key); } catch { outcome = "uncertain"; }
        return repository.transact("review-customer", key, initial, document => {
          if (document.requestId !== requestId || !document.pending || document.pending.key !== found.pending?.key) return null;
          if (outcome === "sent") { document.lastSentAt = now().toISOString(); clear(document); return null; }
          if (outcome === "rejected") return reschedule(document, document.pending);
          return nextReviewRequestAt(now().toISOString(), document.pending.timeZone);
        });
      }
      const person = await directory.customer(found.customerId);
      let available = false;
      try { available = person ? await sender.available(storeId, found.customerId, "email") : false; } catch { available = false; }
      let claimed: Request | null;
      try {
        claimed = await repository.transact("review-customer", key, initial, async document => {
          if (document.requestId !== requestId || document.pending?.status !== "pending") return null;
          const request = document.pending;
          const instant = now().getTime(); const due = Date.parse(request.dueAt);
          if (instant < due) return null;
          if (!person) { clear(document); return null; }
          // Ordinary queue latency within 10:00 is tolerated; missed execution moves to the next morning.
          if (instant >= due + 60000 || !available) { await reschedule(document, request); return null; }
          request.status = "uncertain"; request.attempt++; request.key = `${request.id}:${request.attempt}`;
          return structuredClone(request);
        }, { storeId, customerId: found.customerId, channel: "email" });
      } catch (error) {
        if (!(error instanceof EngagementConsentChangedError)) throw error;
        await repository.transact("review-customer", key, initial, document => { if (document.requestId === requestId && document.pending?.status === "pending") clear(document); });
        return null;
      }
      if (!claimed || !person) {
        const current = await repository.read("review-customer", key, initial);
        return current.requestId === requestId ? current.pending?.dueAt ?? null : null;
      }
      const greeting = claimed.customerName.trim() ? `Ciao ${claimed.customerName.trim()},` : "Ciao!";
      let outcome: "sent" | "rejected" | "uncertain";
      try {
        outcome = await sender.send({ storeId, customer: person, channel: "email", key: claimed.key!,
          title: `Com’è stata la tua esperienza con ${claimed.storeName}?`,
          body: `${greeting} grazie per aver scelto ${claimed.storeName}! Com’è stata la tua esperienza? Se ti va, raccontala con una recensione su Google: ${claimed.googleReviewUrl}. Grazie per il tuo tempo! Il team di ${claimed.storeName}.` });
      } catch { outcome = "uncertain"; }
      return repository.transact("review-customer", key, initial, document => {
        if (document.requestId !== requestId || document.pending?.key !== claimed.key) return null;
        if (outcome === "sent") { document.lastSentAt = now().toISOString(); clear(document); return null; }
        if (outcome === "rejected") return reschedule(document, document.pending);
        return nextReviewRequestAt(now().toISOString(), document.pending.timeZone);
      });
    }
  };
  return service;
}
