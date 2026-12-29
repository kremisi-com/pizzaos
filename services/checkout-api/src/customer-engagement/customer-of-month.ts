import { currentDocument, emptyPreferences } from "./preferences";
import { isDeepStrictEqual } from "node:util";
import type { CustomerOfMonthConfiguration, CustomerOfMonthMutation, IndividualActor } from "@pizzaos/domain";
import { OrderingError } from "../ordering-error";
import type { CustomerEngagementOptions } from "./contract";
import { marketingAtLocalDate, marketingLocalDate, nextMarketingAt, validMarketingTime } from "./marketing-calendar";
import {
  monthlyAwardKind, monthlyConfiguration, monthlyConfigurationKind,
  type MonthlyAwardDocument, type MonthlyChannel, type MonthlyConfigurationDocument
} from "./customer-of-month-model";
import { EngagementConsentChangedError } from "./repository";

const dayMs = 86400000;
const claimMs = 60000;
const reconciliationMs = 15 * 60000;
const channels = ["email", "push"] as const;

function shiftMonth(month: string, offset: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function localMonthStart(month: string, timeZone: string, time: string): string {
  const date = `${month}-01`;
  return marketingAtLocalDate(date, timeZone, time)
    ?? nextMarketingAt(new Date(Date.parse(`${date}T00:00:00Z`) + 14 * 3600000).toISOString(), timeZone, time);
}

function firstPeriod(now: Date, timeZone: string, time: string): string {
  const month = marketingLocalDate(now.toISOString(), timeZone).slice(0, 7);
  return now.getTime() <= Date.parse(localMonthStart(month, timeZone, time)) ? shiftMonth(month, -1) : month;
}

function nextPeriod(document: MonthlyConfigurationDocument, rows: MonthlyAwardDocument[], timeZone: string) {
  if (!document.configuration.enabled || !document.firstMonth) return null;
  const previous = rows[0]?.month;
  const month = previous && previous >= document.firstMonth ? shiftMonth(previous, 1) : document.firstMonth;
  const next = shiftMonth(month, 1);
  return { month, from: localMonthStart(month, timeZone, "00:00"), until: localMonthStart(next, timeZone, "00:00"),
    scheduledAt: localMonthStart(next, timeZone, document.configuration.sendTime) };
}

function invalid(): never { throw new OrderingError("invalid_input", "Controlla le impostazioni del Cliente del mese."); }

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function validField(field: keyof CustomerOfMonthConfiguration, value: unknown, now: Date): boolean {
  switch (field) {
    case "enabled": return typeof value === "boolean";
    case "title": return typeof value === "string" && value.length <= 120;
    case "body": return typeof value === "string" && value.length <= 2000;
    case "sendTime": return validMarketingTime(value);
    case "validityDays": return typeof value === "number" && Number.isSafeInteger(value) && value > 0
      && Number.isFinite(new Date(now.getTime() + value * dayMs).getTime());
    case "reward": return value === null || record(value) && Object.keys(value).length === 2
      && (value.kind === "coupon" || value.kind === "offer") && typeof value.templateId === "string"
      && Boolean(value.templateId.trim()) && value.templateId.length <= 200;
  }
}

export function createCustomerOfMonthService(options: CustomerEngagementOptions) {
  const { repository, directory, sender, monthlyAwards } = options;
  const now = options.now ?? (() => new Date());
  const read = (storeId: string) => repository.read(monthlyConfigurationKind, storeId, monthlyConfiguration(storeId));
  const history = (storeId: string) => repository.find<MonthlyAwardDocument>(monthlyAwardKind, { storeId })
    .then(rows => rows.sort((a, b) => b.month.localeCompare(a.month)));
  async function currentChannels(storeId: string, customerId: string, attempted: MonthlyChannel[] = []) {
    const { preferences } = currentDocument(await repository.read("preferences", JSON.stringify([storeId, customerId]), emptyPreferences(storeId, customerId)));
    if (!preferences.profiling) return null;
    for (const channel of channels) {
      if (preferences[channel] && !attempted.includes(channel) && await sender.available(storeId, customerId, channel)) return channel;
    }
    return null;
  }

  async function finalize(item: MonthlyAwardDocument, key: string, claimUntil: string | null, outcome: "sent" | "rejected" | "uncertain") {
    if (outcome === "uncertain") return;
    await repository.transact(monthlyAwardKind, item.id, item, row => {
      if (row.notification !== "uncertain" || row.delivery?.key !== key || row.delivery.claimUntil !== claimUntil) return;
      row.notification = outcome === "sent" ? "sent" : "pending";
      row.delivery.key = null;
      row.delivery.claimUntil = null;
    });
  }

  async function dispatch(item: MonthlyAwardDocument) {
    if (!item.delivery || !item.customerId || item.notification !== "pending" && item.notification !== "uncertain") return;
    let recoverChannel: MonthlyChannel | undefined;
    if (item.notification === "uncertain") {
      const { key, claimUntil } = item.delivery;
      if (!key || claimUntil && Date.parse(claimUntil) > now().getTime()) return;
      const outcome = await (sender.attemptStatus ? sender.attemptStatus(key) : sender.reconcile(key)).catch(() => "uncertain" as const);
      if (outcome === "unattempted") {
        recoverChannel = item.delivery.attempted.at(-1);
        if (!recoverChannel) return;
      } else {
        await finalize(item, key, claimUntil, outcome);
        if (outcome !== "rejected") return;
        item = await repository.read(monthlyAwardKind, item.id, item);
      }
    }
    if ((!recoverChannel && item.notification !== "pending") || !item.delivery || !item.customerId) return;
    const customer = await directory.customer(item.customerId);
    // A worker could resume late after its lease. Recover the same provider key and
    // channel until rejection is confirmed, even when the recipient's preferences change.
    const excluded = recoverChannel ? channels.filter(channel => channel !== recoverChannel) : item.delivery.attempted;
    const channel = customer && Date.parse(item.delivery.expiresAt) > now().getTime()
      ? await currentChannels(item.storeId, item.customerId, excluded) : null;
    if (!customer || !channel) {
      if (recoverChannel) return;
      await repository.transact(monthlyAwardKind, item.id, item, row => {
        if (row.notification === "pending") row.notification = row.delivery?.attempted.length ? "failed" : "skipped";
      });
      return;
    }
    const key = `${item.id}:${channel}`;
    let delivery;
    try {
      delivery = await repository.transact(monthlyAwardKind, item.id, item, row => {
        if (!row.delivery || Date.parse(row.delivery.expiresAt) <= now().getTime()) return null;
        if (recoverChannel) {
          if (row.notification !== "uncertain" || row.delivery.key !== key || row.delivery.claimUntil !== item.delivery?.claimUntil) return null;
        } else {
          if (row.notification !== "pending" || row.delivery.attempted.includes(channel)) return null;
          row.delivery.attempted.push(channel);
        }
        row.notification = "uncertain";
        row.delivery.key = key;
        row.delivery.claimUntil = new Date(now().getTime() + claimMs).toISOString();
        return structuredClone(row.delivery);
      }, { storeId: item.storeId, customerId: item.customerId, profiling: true, channel });
    } catch (error) {
      if (error instanceof EngagementConsentChangedError) return;
      throw error;
    }
    if (!delivery) return;
    const outcome = await sender.send({ storeId: item.storeId, customer, channel, key, title: delivery.title, body: delivery.body })
      .catch(() => "uncertain" as const);
    await finalize(item, key, delivery.claimUntil, outcome);
    if (outcome === "rejected") await dispatch(await repository.read(monthlyAwardKind, item.id, item));
  }

  return {
    async configuration(storeId: string) { return (await read(storeId)).configuration; },
    async save(actor: IndividualActor, storeId: string, input: CustomerOfMonthMutation, timeZone: string) {
      const at = now();
      const initial = monthlyConfiguration(storeId);
      if (!record(input) || !Object.keys(input).length) invalid();
      const fields = Object.keys(input) as (keyof CustomerOfMonthConfiguration)[];
      for (const field of fields) {
        const change = input[field];
        if (!Object.hasOwn(initial.configuration, field) || !record(change) || Object.keys(change).length !== 2
          || !validField(field, change.expected, at) || !validField(field, change.value, at)) invalid();
      }
      const previous = await history(storeId);
      return repository.transact(monthlyConfigurationKind, storeId, initial, async document => {
        const before = document.configuration;
        const configuration = { ...before };
        for (const field of fields) {
          const change = input[field]!;
          if (!isDeepStrictEqual(before[field], change.expected) && !isDeepStrictEqual(before[field], change.value)) {
            throw new OrderingError("revision_conflict", "Le impostazioni del Cliente del mese sono cambiate.");
          }
          Object.assign(configuration, { [field]: change.value });
        }
        if (configuration.enabled && (!configuration.reward || !configuration.title.trim() || !configuration.body.trim())) invalid();
        if (isDeepStrictEqual(before, configuration)) return configuration;
        document.configuration = configuration;
        if (!configuration.enabled) document.firstMonth = null;
        else if (!before.enabled || before.sendTime !== configuration.sendTime) {
          if (!before.enabled) document.firstMonth = firstPeriod(at, timeZone, configuration.sendTime);
          document.generation++;
          const period = nextPeriod(document, previous, timeZone);
          if (period) await options.admit(storeId, `@customer-of-month:${document.generation}`,
            period.scheduledAt < at.toISOString() ? at.toISOString() : period.scheduledAt);
        }
        return configuration;
      }, { storeId, operator: actor });
    },
    async results(storeId: string) {
      return (await history(storeId)).map(({ month, customerId, points, status, notification }) => ({ month, customerId, points, status, notification }));
    },
    async run(storeId: string) {
      const document = await read(storeId);
      const previous = await history(storeId);
      const { timeZone } = await directory.store(storeId);
      const period = nextPeriod(document, previous, timeZone);
      if (monthlyAwards && period && Date.parse(period.scheduledAt) <= now().getTime()) {
        const candidates = await monthlyAwards.candidates(storeId, period);
        let winner = null;
        for (const candidate of candidates) {
          const channel = await currentChannels(storeId, candidate.customerId);
          if (channel) { winner = { candidate, channel }; break; }
        }
        try {
          await monthlyAwards.award({ storeId, period: { ...period, configuration: document.configuration, generation: document.generation },
            candidates, winner, at: now(), timeZone });
        } catch (error) {
          if (!(error instanceof OrderingError) || error.code !== "revision_conflict") throw error;
        }
      }
      for (const item of await history(storeId)) await dispatch(item);
    },
    async next(storeId: string, generation: number): Promise<string | null> {
      const document = await read(storeId);
      if (document.generation !== generation) return null;
      const rows = await history(storeId);
      const { timeZone } = await directory.store(storeId);
      const period = nextPeriod(document, rows, timeZone);
      const at = now().getTime();
      const next = period ? [Math.max(at + 1000, Date.parse(period.scheduledAt))] : [];
      for (const row of rows) {
        if (row.notification === "pending") next.push(at + 1000);
        if (row.notification === "uncertain" && row.delivery && Date.parse(row.delivery.expiresAt) > at) {
          next.push(Math.max(at + reconciliationMs, Date.parse(row.delivery.claimUntil ?? "") || 0));
        }
      }
      return next.length ? new Date(Math.min(...next)).toISOString() : null;
    }
  };
}
