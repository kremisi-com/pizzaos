// @vitest-environment node
// Independent acceptance tests: REQUIREMENTS.md and CONTRACT_DESIGN.md only.
import { choose } from "./customer-engagement/preferences.test-fixture";
import { describe, expect, it, vi } from "vitest";
import type { CustomerCoupon, CustomerMarketingAutomationConfiguration, CustomerMarketingAutomationMutation, IndividualActor } from "@pizzaos/domain";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";
import { createCustomerEngagementService, createMemoryEngagementRepository, EngagementConsentChangedError, marketingLocalDate, nextMarketingAt } from "./customer-engagement";
import type { CustomerCampaignSender, CustomerEngagementOptions, EngagementRepository } from "./customer-engagement";
import { createReviewRequestService } from "./customer-engagement/review-requests";

const admin: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
const alice: IndividualActor = { id: "alice", name: "Alice", email: "alice@example.test" };
const defaults: CustomerMarketingAutomationConfiguration = {
  inactivityEnabled: false, inactivityDays: 30, inactivityCouponId: null,
  inactivityTitle: "", inactivityBody: "", inactivityValidityDays: 14, inactivitySendTime: "10:00",
  reviewCouponEnabled: false, reviewCouponId: null, reviewValidityDays: 14,
  reviewSendTime: "10:00", birthdaySendTime: "10:00"
};
function fixture() {
  let time = new Date("2026-12-04T09:00:00Z");
  const profiles = createCustomerProfileService({ repository: createMemoryCustomerProfiles() });
  const repository = createMemoryEngagementRepository(() => true);
  const sender = {
    available: vi.fn<CustomerCampaignSender["available"]>(async () => true),
    send: vi.fn<CustomerCampaignSender["send"]>(async () => "sent"),
    reconcile: vi.fn<CustomerCampaignSender["reconcile"]>(async () => "uncertain")
  };
  const directory = {
    authorize: vi.fn(async (actor: IndividualActor, storeId: string) => {
      if (actor.id !== admin.id || storeId !== "store-a") throw Object.assign(new Error("Non autorizzato"), { code: "forbidden" });
    }),
    customers: vi.fn(async () => [alice]), customer: vi.fn(async (id: string): Promise<IndividualActor | null> => id === alice.id ? alice : null),
    store: vi.fn(async () => ({ timeZone: "Europe/Rome" }))
  };
  const history: { customerId: string; orderId: string; completedAt: string }[] = [];
  const benefits = new Map<string, CustomerCoupon>();
  const coupons = {
    list: vi.fn(async () => [...benefits.values()]), assign: vi.fn(async () => undefined),
    lastCompleted: vi.fn(async () => structuredClone(history)),
    assignAutomatic: vi.fn(async (input: { requestId: string; validityDays: number; customerId: string; expectedLastCompletedOrderId?: string }): Promise<CustomerCoupon | null> => {
      const previous = benefits.get(input.requestId); if (previous) return previous;
      if (input.expectedLastCompletedOrderId && history.find(item => item.customerId === input.customerId)?.orderId !== input.expectedLastCompletedOrderId) throw Object.assign(new Error("Completamento cambiato"), { code: "revision_conflict" });
      const coupon: CustomerCoupon = { id: input.requestId, code: "PERSONALE-10", kind: "percent", value: 10, minimumCents: 1500, productIds: ["pizza-1"], personal: true, available: true, startsAt: time.toISOString(), endsAt: new Date(time.getTime() + input.validityDays * 86400000).toISOString() };
      benefits.set(input.requestId, coupon); return coupon;
    })
  };
  const options = { profiles, repository, sender, directory, coupons, admit: vi.fn<CustomerEngagementOptions["admit"]>(async () => undefined), now: () => time };
  return { service: createCustomerEngagementService(options), options, directory, sender, coupons, history, benefits, setTime: (value: string) => { time = new Date(value); } };
}
const enable: CustomerMarketingAutomationMutation = {
  inactivityEnabled: { expected: false, value: true }, inactivityCouponId: { expected: null, value: "private-template" },
  inactivityTitle: { expected: "", value: "Torna a trovarci" }, inactivityBody: { expected: "", value: "Un vantaggio per il tuo prossimo ordine." }
};

describe("automazioni marketing: configurazione indipendente", () => {
  it("restituisce tutti i default e persiste tra due istanze senza contaminare un'altra sede", async () => {
    const f = fixture();
    expect(await f.service.automation(admin, "store-a")).toEqual(defaults);
    await f.service.saveAutomation(admin, "store-a", enable);
    const restarted = createCustomerEngagementService(f.options);
    expect(await restarted.automation(admin, "store-a")).toMatchObject({ inactivityEnabled: true, inactivityCouponId: "private-template" });
    f.directory.authorize.mockResolvedValue(undefined);
    expect(await restarted.automation(admin, "store-b")).toEqual(defaults);
    expect(await restarted.automationDeliveries(admin, "store-b")).toEqual([]);
  });

  it("richiede autenticazione e ruolo sede per configurazione, mutazione e registro", async () => {
    const f = fixture();
    for (const actor of [null, alice, admin]) {
      const store = actor === admin ? "store-b" : "store-a";
      const code = actor ? "forbidden" : "unauthorized";
      await expect(f.service.automation(actor, store)).rejects.toMatchObject({ code });
      await expect(f.service.saveAutomation(actor, store, enable)).rejects.toMatchObject({ code });
      await expect(f.service.automationDeliveries(actor, store)).rejects.toMatchObject({ code });
    }
    expect(await f.service.automation(admin, "store-a")).toEqual(defaults);
  });

  it("conserva omissioni e scritture indipendenti concorrenti; replay confermato è idempotente", async () => {
    const f = fixture();
    const first: CustomerMarketingAutomationMutation = { inactivityDays: { expected: 30, value: 60 } };
    await Promise.all([
      f.service.saveAutomation(admin, "store-a", first),
      f.service.saveAutomation(admin, "store-a", { reviewSendTime: { expected: "10:00", value: "17:45" } })
    ]);
    expect(await f.service.saveAutomation(admin, "store-a", first)).toEqual({ ...defaults, inactivityDays: 60, reviewSendTime: "17:45" });
  });

  it("rifiuta il comando intero se un expected è obsoleto e non reinterpreta il draft in coda", async () => {
    const f = fixture();
    await f.service.saveAutomation(admin, "store-a", { inactivityDays: { expected: 30, value: 90 } });
    await expect(f.service.saveAutomation(admin, "store-a", {
      inactivityDays: { expected: 30, value: 60 }, reviewSendTime: { expected: "10:00", value: "12:00" }
    })).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await f.service.automation(admin, "store-a")).toEqual({ ...defaults, inactivityDays: 90 });
  });

  it("due scritture concorrenti dello stesso campo ammettono una sola scelta", async () => {
    const f = fixture();
    const results = await Promise.allSettled(([60, 90] as const).map(value => f.service.saveAutomation(admin, "store-a", { inactivityDays: { expected: 30, value } })));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toEqual([expect.objectContaining({ reason: expect.objectContaining({ code: "revision_conflict" }) })]);
  });

  it("richiede titolo, testo e modello per inattività; svuota il modello solo disattivando atomicamente", async () => {
    const f = fixture();
    await expect(f.service.saveAutomation(admin, "store-a", { inactivityEnabled: { expected: false, value: true } })).rejects.toMatchObject({ code: "invalid_input" });
    await f.service.saveAutomation(admin, "store-a", enable);
    await expect(f.service.saveAutomation(admin, "store-a", { inactivityCouponId: { expected: "private-template", value: null } })).rejects.toMatchObject({ code: "invalid_input" });
    const result = await f.service.saveAutomation(admin, "store-a", { inactivityEnabled: { expected: true, value: false }, inactivityCouponId: { expected: "private-template", value: null } });
    expect(result).toMatchObject({ inactivityEnabled: false, inactivityCouponId: null, inactivityTitle: "Torna a trovarci" });
  });

  it("coupon recensione richiede modello ma nessun titolo o testo inattività", async () => {
    const f = fixture();
    await expect(f.service.saveAutomation(admin, "store-a", { reviewCouponEnabled: { expected: false, value: true } })).rejects.toMatchObject({ code: "invalid_input" });
    expect(await f.service.saveAutomation(admin, "store-a", { reviewCouponEnabled: { expected: false, value: true }, reviewCouponId: { expected: null, value: "private-template" } })).toEqual({ ...defaults, reviewCouponEnabled: true, reviewCouponId: "private-template" });
  });

  it.each([
    ["inactivityDays", 45], ["inactivityDays", "30"],
    ["inactivityValidityDays", 0], ["inactivityValidityDays", -1], ["inactivityValidityDays", 1.5],
    ["reviewValidityDays", Number.MAX_SAFE_INTEGER + 1], ["reviewValidityDays", "14"],
    ["inactivitySendTime", "24:00"], ["reviewSendTime", "9:00"], ["birthdaySendTime", "10:60"],
    ["inactivitySendTime", "10:00:00"], ["inactivitySendTime", null],
    ["inactivityTitle", "a".repeat(121)], ["inactivityBody", "a".repeat(2001)],
    ["inactivityEnabled", "false"], ["unknown", true]
  ])("rifiuta %s non valido (%s) senza applicazioni parziali", async (field, value) => {
    const f = fixture();
    const input = { [field]: { expected: defaults[field as keyof typeof defaults], value }, reviewSendTime: { expected: "10:00", value: "11:00" } };
    if (field === "reviewSendTime") input.reviewSendTime = { expected: "10:00", value: String(value) };
    await expect(f.service.saveAutomation(admin, "store-a", input as CustomerMarketingAutomationMutation)).rejects.toMatchObject({ code: "invalid_input" });
    expect(await f.service.automation(admin, "store-a")).toEqual(defaults);
  });

  it("accetta estremi orari e lunghezze massime dichiarate", async () => {
    const f = fixture();
    expect(await f.service.saveAutomation(admin, "store-a", {
      inactivitySendTime: { expected: "10:00", value: "00:00" }, reviewSendTime: { expected: "10:00", value: "23:59" },
      inactivityTitle: { expected: "", value: "a".repeat(120) }, inactivityBody: { expected: "", value: "a".repeat(2000) },
      reviewValidityDays: { expected: 14, value: 1 }
    })).toMatchObject({ inactivitySendTime: "00:00", reviewSendTime: "23:59", reviewValidityDays: 1 });
  });
});

describe("recensione con coupon: contratto pubblico indipendente", () => {
  async function pending() {
    const f = fixture();
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true } });
    await f.service.saveReviewRequest(admin, "store-a", { enabled: { expected: false, value: true }, googleReviewUrl: { expected: null, value: "https://g.page/r/store-a/review" } });
    await f.service.saveAutomation(admin, "store-a", { reviewCouponEnabled: { expected: false, value: true }, reviewCouponId: { expected: null, value: "review-template" }, reviewSendTime: { expected: "10:00", value: "16:30" } });
    const reviews = createReviewRequestService(f.options);
    await reviews.completed({ storeId: "store-a", orderId: "review-order", customerId: alice.id, customerName: alice.name, storeName: "Sede A", timeZone: "Europe/Rome", completedAt: f.options.now().toISOString() });
    const admission = f.options.admit.mock.calls.at(-1);
    if (!admission) throw new Error("Nessuna recensione programmata.");
    return { ...f, reviews, requestId: admission[1], scheduledAt: admission[2] };
  }

  it("programma al nuovo orario e conserva coupon/durata/orario quando disattivata dopo ammissione", async () => {
    const f = await pending();
    expect(f.scheduledAt).toBe("2026-12-05T15:30:00.000Z");
    await f.service.saveAutomation(admin, "store-a", {
      reviewCouponEnabled: { expected: true, value: false }, reviewCouponId: { expected: "review-template", value: null },
      reviewSendTime: { expected: "16:30", value: "10:00" }, reviewValidityDays: { expected: 14, value: 30 }
    });
    f.setTime(f.scheduledAt); await f.service.runReviewRequest("store-a", f.requestId);
    expect(f.coupons.assignAutomatic).toHaveBeenCalledWith(expect.objectContaining({ couponId: "review-template", validityDays: 14, customerId: alice.id }));
    const message = f.sender.send.mock.calls[0]?.[0];
    expect(message?.channel).toBe("email");
    expect(message?.body).toContain("https://g.page/r/store-a/review");
    expect(message?.body).toContain("PERSONALE-10");
    expect(f.benefits.size).toBe(1);
  });

  it("modello invalido non impedisce l'invio della recensione", async () => {
    const f = await pending(); f.coupons.assignAutomatic.mockResolvedValueOnce(null);
    f.setTime(f.scheduledAt); await f.service.runReviewRequest("store-a", f.requestId);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(f.sender.send.mock.calls[0]?.[0].body).toContain("https://g.page/r/store-a/review");
    expect(f.benefits.size).toBe(0);
    const delivery = (await f.service.automationDeliveries(admin, "store-a")).find(item => item.type === "review" && item.customerId === alice.id);
    expect(delivery).toMatchObject({ status: "sent", reason: expect.any(String) });
    expect(delivery?.reason).toMatch(/coupon/i);
    expect(delivery?.reason).not.toContain("review-template");
  });

  it("retry della recensione recupera lo stesso beneficio senza spostarne la scadenza", async () => {
    const f = await pending(); f.sender.send.mockResolvedValueOnce("rejected");
    f.setTime(f.scheduledAt); const next = await f.service.runReviewRequest("store-a", f.requestId);
    const first = structuredClone([...f.benefits.values()][0]);
    expect(first?.endsAt).toBeTruthy(); expect(next).toBeTruthy();
    f.setTime(next!); await createCustomerEngagementService(f.options).runReviewRequest("store-a", f.requestId);
    expect(f.benefits.size).toBe(1); expect([...f.benefits.values()][0]).toEqual(first);
    expect(f.sender.send).toHaveBeenCalledTimes(2);
    expect(f.sender.send.mock.calls.every(([message]) => message.body.includes("PERSONALE-10"))).toBe(true);
  });

  it("risposta assegnazione persa dopo commit recupera il coupon prima del primo invio senza riconciliare il provider", async () => {
    const f = await pending();
    const assign = f.coupons.assignAutomatic.getMockImplementation()!;
    f.coupons.assignAutomatic.mockImplementationOnce(async input => { await assign(input); throw new Error("Risposta assegnazione persa dopo commit"); });
    f.setTime(f.scheduledAt); const lease = await f.service.runReviewRequest("store-a", f.requestId);
    const committed = structuredClone([...f.benefits.values()][0]);
    expect(committed?.code).toBeTruthy(); expect(f.sender.send).not.toHaveBeenCalled(); expect(f.sender.reconcile).not.toHaveBeenCalled();
    expect(lease).toBeTruthy(); f.setTime(lease!);
    const restarted = createCustomerEngagementService(f.options);
    const scheduled = await restarted.runReviewRequest("store-a", f.requestId);
    expect(scheduled).toBe("2026-12-06T15:30:00.000Z"); expect(f.sender.reconcile).not.toHaveBeenCalled();
    f.setTime(scheduled!); await restarted.runReviewRequest("store-a", f.requestId);
    expect([...f.benefits.values()]).toEqual([committed]);
    expect(f.sender.send).toHaveBeenCalledTimes(1); expect(f.sender.reconcile).not.toHaveBeenCalled();
    expect(f.sender.send.mock.calls[0]?.[0].body).toContain(committed!.code);
  });
});

describe("calendario marketing: contratto pubblico indipendente", () => {
  it.each([
    ["2026-12-04T08:59:59Z", "10:00", false, "2026-12-04T09:00:00.000Z"],
    ["2026-12-04T09:00:00Z", "10:00", false, "2026-12-04T09:00:00.000Z"],
    ["2026-12-04T09:00:00.001Z", "10:00", false, "2026-12-05T09:00:00.000Z"],
    ["2026-12-04T09:00:01Z", "10:00", false, "2026-12-05T09:00:00.000Z"],
    ["2026-12-04T08:00:00Z", "10:00", true, "2026-12-05T09:00:00.000Z"],
    ["2027-03-27T20:00:00Z", "10:00", true, "2027-03-28T08:00:00.000Z"],
    ["2027-10-30T20:00:00Z", "10:00", true, "2027-10-31T09:00:00.000Z"],
    ["2027-03-27T20:00:00Z", "02:30", true, "2027-03-28T01:00:00.000Z"],
    ["2027-10-30T20:00:00Z", "02:30", true, "2027-10-31T00:30:00.000Z"],
    ["2026-12-04T23:30:00Z", "10:00", true, "2026-12-06T09:00:00.000Z"]
  ])("calcola %s alle %s (prossimo giorno %s)", (instant, time, nextDay, expected) => {
    expect(nextMarketingAt(instant, "Europe/Rome", time, nextDay)).toBe(expected);
  });

  it("usa il giorno locale della sede, anche quando UTC ha un'altra data", () => {
    expect(marketingLocalDate("2026-12-04T23:30:00Z", "Europe/Rome")).toBe("2026-12-05");
    expect(marketingLocalDate("2026-12-04T02:00:00Z", "America/New_York")).toBe("2026-12-03");
    expect(nextMarketingAt("2026-12-04T02:00:00Z", "America/New_York", "23:00")).toBe("2026-12-04T04:00:00.000Z");
  });
});

describe("inattività: osservazioni indipendenti attraverso il worker pubblico", () => {
  async function eligible() {
    const f = fixture();
    f.history.push({ customerId: alice.id, orderId: "completed-november", completedAt: "2026-11-04T20:00:00Z" });
    await f.service.saveAutomation(admin, "store-a", enable);
    await choose(f.service, alice, "store-a", { profiling: { expected: false, value: true }, email: { expected: false, value: true } });
    return f;
  }

  it("non profila un acquisto di dodici mesi fa, anche se l’offerta era già in attesa", async () => {
    const f = await eligible();
    f.history[0] = { customerId: alice.id, orderId: "boundary", completedAt: "2025-12-04T09:00:00Z" };
    f.setTime("2026-12-04T08:00:00Z");
    await f.service.runInactivity("store-a");
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ status: "pending" }));
    f.setTime("2026-12-04T09:00:00Z");
    await f.service.runInactivity("store-a");
    expect(f.coupons.assignAutomatic).not.toHaveBeenCalled();
    expect(f.sender.send).not.toHaveBeenCalled();
    const old = await eligible();
    old.history[0] = { customerId: alice.id, orderId: "expired", completedAt: "2025-12-03T09:00:00Z" };
    await old.service.runInactivity("store-a");
    expect(await old.service.automationDeliveries(admin, "store-a")).toEqual([]);
  });

  it("ricontrolla i dodici mesi dopo l’assegnazione senza revocare il coupon già emesso", async () => {
    const f = await eligible();
    f.history[0] = { customerId: alice.id, orderId: "late", completedAt: "2025-12-04T09:00:01Z" };
    const assign = f.coupons.assignAutomatic.getMockImplementation()!;
    f.coupons.assignAutomatic.mockImplementationOnce(async input => {
      const coupon = await assign(input);
      f.setTime("2026-12-04T09:00:01Z");
      return coupon;
    });
    await f.service.runInactivity("store-a");
    expect(f.benefits.size).toBe(1);
    expect(f.sender.send).not.toHaveBeenCalled();
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ status: "skipped" }));
  });

  it("revoca profilazione dopo programmazione, con email ancora autorizzata", async () => {
    const f = await eligible();
    f.setTime("2026-12-04T08:00:00Z");
    await f.service.runInactivity("store-a");
    await choose(f.service, alice, "store-a", { profiling: { expected: true, value: false } });
    f.setTime("2026-12-04T09:00:00Z");
    await f.service.runInactivity("store-a");
    expect(f.coupons.assignAutomatic).not.toHaveBeenCalled();
    expect(f.sender.send).not.toHaveBeenCalled();
    expect(await f.service.preferences(alice, "store-a")).toMatchObject({ email: true, profiling: false });
  });

  it("il 4 dicembre include il 4 novembre e lo storico; due worker non duplicano beneficio o messaggio", async () => {
    const f = await eligible();
    await Promise.all([f.service.runInactivity("store-a"), createCustomerEngagementService(f.options).runInactivity("store-a")]);
    expect(f.benefits.size).toBe(1);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(f.coupons.assignAutomatic).toHaveBeenCalledWith(expect.objectContaining({ customerId: alice.id, couponId: "private-template", expectedLastCompletedOrderId: "completed-november", validityDays: 14 }));
    expect(f.sender.send.mock.calls[0]?.[0]).toMatchObject({ channel: "email", title: "Torna a trovarci" });
    const body = f.sender.send.mock.calls[0]?.[0].body ?? "";
    expect(body).toContain("PERSONALE-10"); expect(body).toContain("10"); expect(body).toContain("15");
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ customerId: alice.id, type: "inactivity", status: "sent" }));
  });

  it("non include il 5 novembre, né un account senza completamenti", async () => {
    const f = await eligible();
    f.history[0] = { customerId: alice.id, orderId: "completed-yesterday-threshold", completedAt: "2026-11-05T00:00:00Z" };
    await f.service.runInactivity("store-a");
    expect(f.benefits.size).toBe(0); expect(f.sender.send).not.toHaveBeenCalled();
    f.history.splice(0); await f.service.runInactivity("store-a");
    expect(f.coupons.assignAutomatic).not.toHaveBeenCalled();
  });

  it("nessun canale non consuma il beneficio; consenso successivo recupera lo storico", async () => {
    const f = fixture();
    f.history.push({ customerId: alice.id, orderId: "historical", completedAt: "2026-10-01T10:00:00Z" });
    await f.service.saveAutomation(admin, "store-a", enable); await f.service.runInactivity("store-a");
    expect(f.coupons.assignAutomatic).not.toHaveBeenCalled();
    await choose(f.service, alice, "store-a", { profiling: { expected: false, value: true }, push: { expected: false, value: true } });
    await f.service.runInactivity("store-a");
    expect(f.benefits.size).toBe(1); expect(f.sender.send.mock.calls[0]?.[0].channel).toBe("push");
  });

  it("conserva titolo, modello, durata e orario della pendente dopo disattivazione", async () => {
    const f = await eligible(); f.setTime("2026-12-04T08:00:00Z");
    await f.service.runInactivity("store-a"); expect(f.sender.send).not.toHaveBeenCalled();
    await f.service.saveAutomation(admin, "store-a", {
      inactivityEnabled: { expected: true, value: false }, inactivityCouponId: { expected: "private-template", value: null },
      inactivityTitle: { expected: "Torna a trovarci", value: "Nuovo titolo" }, inactivityValidityDays: { expected: 14, value: 30 },
      inactivitySendTime: { expected: "10:00", value: "15:00" }
    });
    f.setTime("2026-12-04T09:00:00Z"); await f.service.runInactivity("store-a");
    expect(f.coupons.assignAutomatic).toHaveBeenCalledWith(expect.objectContaining({ couponId: "private-template", validityDays: 14 }));
    expect(f.sender.send.mock.calls[0]?.[0].title).toBe("Torna a trovarci");
  });

  it("un nuovo completamento prima del claim salta la pendente senza assegnazione", async () => {
    const f = await eligible(); f.setTime("2026-12-04T08:00:00Z"); await f.service.runInactivity("store-a");
    f.history[0] = { customerId: alice.id, orderId: "new-completed", completedAt: "2026-12-04T08:30:00Z" };
    f.setTime("2026-12-04T09:00:00Z"); await f.service.runInactivity("store-a");
    expect(f.benefits.size).toBe(0); expect(f.sender.send).not.toHaveBeenCalled();
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ type: "inactivity", status: "skipped" }));
  });

  it("modello non valido registra il motivo e ritenta la scansione successiva senza inviare", async () => {
    const f = await eligible(); f.coupons.assignAutomatic.mockResolvedValueOnce(null);
    await f.service.runInactivity("store-a"); expect(f.sender.send).not.toHaveBeenCalled();
    const first = await f.service.automationDeliveries(admin, "store-a");
    expect(first).toContainEqual(expect.objectContaining({ type: "inactivity", reason: expect.any(String) }));
    f.setTime("2026-12-05T09:00:00Z"); await f.service.runInactivity("store-a");
    expect(f.benefits.size).toBe(1); expect(f.sender.send).toHaveBeenCalledTimes(1);
  });

  it("rifiuto email certo consente push, timeout ammette solo riconciliazione", async () => {
    const f = await eligible(); await choose(f.service, alice, "store-a", { profiling: { expected: false, value: true }, push: { expected: false, value: true } });
    f.sender.send.mockResolvedValueOnce("rejected"); await f.service.runInactivity("store-a");
    expect(f.sender.send.mock.calls.map(([input]) => input.channel)).toEqual(["email", "push"]);
    expect(f.benefits.size).toBe(1);
    const uncertain = await eligible(); await choose(uncertain.service, alice, "store-a", { push: { expected: false, value: true } });
    uncertain.sender.send.mockRejectedValueOnce(new Error("Risposta persa dopo accettazione"));
    await uncertain.service.runInactivity("store-a");
    await uncertain.service.runInactivity("store-a");
    expect(uncertain.sender.send).toHaveBeenCalledTimes(1);
    expect(uncertain.sender.reconcile).toHaveBeenCalled();
    expect(await uncertain.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ status: "uncertain" }));
    uncertain.sender.reconcile.mockResolvedValueOnce("sent"); await uncertain.service.runInactivity("store-a");
    expect(uncertain.sender.send).toHaveBeenCalledTimes(1);
    expect(await uncertain.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ status: "sent" }));
  });

  it("scansione tardiva rinvia al prossimo orario locale senza recupero arbitrario", async () => {
    const f = await eligible(); f.setTime("2026-12-04T09:01:00Z");
    await f.service.runInactivity("store-a"); expect(f.sender.send).not.toHaveBeenCalled();
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ scheduledAt: "2026-12-05T09:00:00.000Z", status: "pending" }));
    f.setTime("2026-12-05T09:00:00Z"); await f.service.runInactivity("store-a");
    expect(f.sender.send).toHaveBeenCalledTimes(1);
  });

  it("commit del coupon con risposta persa recupera lo stesso beneficio prima di inviare senza falso stato provider incerto", async () => {
    const f = await eligible();
    const assign = f.coupons.assignAutomatic.getMockImplementation()!;
    f.coupons.assignAutomatic.mockImplementationOnce(async input => { await assign(input); throw new Error("Risposta assegnazione persa dopo commit"); });
    await f.service.runInactivity("store-a").catch(() => undefined);
    const committed = structuredClone([...f.benefits.values()][0]);
    expect(committed?.code).toBeTruthy(); expect(f.sender.send).not.toHaveBeenCalled(); expect(f.sender.reconcile).not.toHaveBeenCalled();
    f.setTime("2026-12-05T09:00:00Z"); await createCustomerEngagementService(f.options).runInactivity("store-a");
    expect([...f.benefits.values()]).toEqual([committed]);
    expect(f.sender.send).toHaveBeenCalledTimes(1); expect(f.sender.reconcile).not.toHaveBeenCalled();
  });

  it.each(["invalid_model", "revision_conflict"] as const)("l'esito vecchio %s dopo scadenza lease non sovrascrive il nuovo invio confermato", async outcome => {
    const f = await eligible();
    let enter = () => {}; let resume = () => {};
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const gate = new Promise<void>(resolve => { resume = resolve; });
    f.coupons.assignAutomatic.mockImplementationOnce(async () => {
      enter(); await gate;
      if (outcome === "revision_conflict") throw Object.assign(new Error("Completamento cambiato"), { code: "revision_conflict" });
      return null;
    });
    const oldWorker = f.service.runInactivity("store-a");
    try {
      await entered; f.setTime("2026-12-05T09:00:00Z");
      await createCustomerEngagementService(f.options).runInactivity("store-a");
      expect(f.benefits.size).toBe(1); expect(f.sender.send).toHaveBeenCalledTimes(1);
      expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ type: "inactivity", status: "sent" }));
    } finally { resume(); await oldWorker; }
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ type: "inactivity", status: "sent" }));
    f.setTime("2026-12-06T09:00:00Z"); await f.service.runInactivity("store-a");
    expect(f.sender.send).toHaveBeenCalledTimes(1); expect(f.benefits.size).toBe(1);
  });

  it("disattivazione confermata durante una lettura tardiva impedisce nuove programmazioni", async () => {
    const f = await eligible();
    let enter = () => {}; let resume = () => {}; let paused = false;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const gate = new Promise<void>(resolve => { resume = resolve; });
    const base = f.options.repository;
    const delayed: EngagementRepository = { ...base, async read(kind, id, initial) {
      const result = await base.read(kind, id, initial);
      if (!paused) { paused = true; enter(); await gate; }
      return result;
    } };
    const scan = createCustomerEngagementService({ ...f.options, repository: delayed }).runInactivity("store-a");
    try {
      await entered;
      await f.service.saveAutomation(admin, "store-a", { inactivityEnabled: { expected: true, value: false } });
    } finally { resume(); await scan; }
    expect(f.benefits.size).toBe(0); expect(f.sender.send).not.toHaveBeenCalled();
    expect(await f.service.automationDeliveries(admin, "store-a")).toEqual([]);
  });

  it("anticipare l'orario ammette un risveglio durevole senza duplicarlo al replay e conserva la vecchia pendente", async () => {
    const f = await eligible(); f.setTime("2026-12-04T07:00:00Z");
    await f.service.runInactivity("store-a");
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ type: "inactivity", status: "pending", scheduledAt: "2026-12-04T09:00:00.000Z" }));
    const before = f.options.admit.mock.calls.length;
    const input: CustomerMarketingAutomationMutation = { inactivitySendTime: { expected: "10:00", value: "09:00" } };
    await f.service.saveAutomation(admin, "store-a", input);
    const wakes = f.options.admit.mock.calls.slice(before).filter(([, , at]) => at === "2026-12-04T08:00:00.000Z");
    expect(wakes).toHaveLength(1);
    expect(wakes[0]?.[1]).toMatch(/^@inactivity-wake:/);
    const after = f.options.admit.mock.calls.length;
    await f.service.saveAutomation(admin, "store-a", input);
    expect(f.options.admit).toHaveBeenCalledTimes(after);
    const bob: IndividualActor = { id: "bob", name: "Bob", email: "bob@example.test" };
    f.directory.customers.mockResolvedValue([alice, bob]);
    f.directory.customer.mockImplementation(async id => id === bob.id ? bob : alice);
    f.history.push({ customerId: bob.id, orderId: "completed-bob", completedAt: "2026-11-01T10:00:00Z" });
    await choose(f.service, bob, "store-a", { profiling: { expected: false, value: true }, email: { expected: false, value: true } });
    f.setTime("2026-12-04T08:00:00Z"); await f.service.runInactivity("store-a");
    expect(f.sender.send).toHaveBeenCalledTimes(1); expect(f.sender.send.mock.calls[0]?.[0].customer.id).toBe(bob.id);
    const deliveries = await f.service.automationDeliveries(admin, "store-a");
    expect(deliveries).toContainEqual(expect.objectContaining({ type: "inactivity", customerId: alice.id, status: "pending", scheduledAt: "2026-12-04T09:00:00.000Z" }));
    expect(deliveries).toContainEqual(expect.objectContaining({ type: "inactivity", customerId: bob.id, status: "sent", scheduledAt: "2026-12-04T08:00:00.000Z" }));
    f.setTime("2026-12-04T09:00:00Z"); await f.service.runInactivity("store-a");
    expect(f.sender.send).toHaveBeenCalledTimes(2); expect(f.benefits.size).toBe(2);
  });

  it("revoca durante assegnazione senza coupon non consuma l'idoneità recuperata dal consenso successivo", async () => {
    const f = await eligible();
    let enter = () => {}; let resume = () => {};
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const gate = new Promise<void>(resolve => { resume = resolve; });
    f.coupons.assignAutomatic.mockImplementationOnce(async () => { enter(); await gate; throw new EngagementConsentChangedError(); });
    const work = f.service.runInactivity("store-a");
    try {
      await entered;
      await choose(f.service, alice, "store-a", { email: { expected: true, value: false } });
    } finally { resume(); await work; }
    expect(f.benefits.size).toBe(0); expect(f.sender.send).not.toHaveBeenCalled();
    await choose(f.service, alice, "store-a", { profiling: { expected: false, value: true }, email: { expected: false, value: true } });
    f.setTime("2026-12-05T09:00:00Z"); await createCustomerEngagementService(f.options).runInactivity("store-a");
    expect(f.benefits.size).toBe(1); expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(f.coupons.assignAutomatic).toHaveBeenLastCalledWith(expect.objectContaining({ expectedLastCompletedOrderId: "completed-november" }));
  });
});

describe("compleanno: beneficio immediato e orario messaggio", () => {
  it("assegna prima dell'orario, invia al prossimo orario nella finestra e non duplica il beneficio", async () => {
    const f = fixture(); f.setTime("2026-12-04T08:00:00Z");
    await choose(f.service, alice, "store-a", { birthday: { expected: null, value: { consent: true, dayMonth: "04/12" } } });
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true } });
    const initial = await f.service.birthday(admin, "store-a");
    await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Buon compleanno", body: "Il beneficio di compleanno", couponId: "birthday-template", daysBefore: 0, daysAfter: 1 });
    await f.service.runBirthdays("store-a");
    expect(f.coupons.assign).toHaveBeenCalledTimes(1); expect(f.sender.send).not.toHaveBeenCalled();
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ type: "birthday", customerId: alice.id, status: "pending", scheduledAt: "2026-12-04T09:00:00.000Z" }));
    f.setTime("2026-12-04T09:00:00Z"); await f.service.runBirthdays("store-a"); await f.service.runBirthdays("store-a");
    expect(f.coupons.assign).toHaveBeenCalledTimes(1); expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(f.sender.send.mock.calls[0]?.[0].title).toBe("Buon compleanno");
  });

  it("blocca il messaggio già programmato se il cliente sposta il compleanno fuori dalla finestra", async () => {
    const f = fixture(); f.setTime("2026-12-04T08:00:00Z");
    await choose(f.service, alice, "store-a", { birthday: { expected: null, value: { consent: true, dayMonth: "04/12" } } });
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true } });
    const initial = await f.service.birthday(admin, "store-a");
    await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Buon compleanno", body: "Il beneficio di compleanno", couponId: "birthday-template", daysBefore: 0, daysAfter: 1 });
    await f.service.runBirthdays("store-a");
    const admission = f.options.admit.mock.calls.find(([, id]) => id.startsWith("birthday:"));
    expect(admission).toBeTruthy();
    await choose(f.service, alice, "store-a", { birthday: { expected: { consent: true, dayMonth: "04/12" }, value: { consent: true, dayMonth: "01/10" } } });
    f.setTime("2026-12-04T09:00:00Z"); await f.service.dispatch("store-a", admission![1]);
    expect(f.sender.send).not.toHaveBeenCalled();
    expect(await f.service.preferences(alice, "store-a")).toMatchObject({ email: true, push: false });
  });

  it("blocca il messaggio già programmato se il cliente revoca il compleanno per la sede mantenendo il marketing", async () => {
    const f = fixture(); f.setTime("2026-12-04T08:00:00Z");
    await choose(f.service, alice, "store-a", { birthday: { expected: null, value: { consent: true, dayMonth: "04/12" } } });
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true } });
    const initial = await f.service.birthday(admin, "store-a");
    await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Buon compleanno", body: "Il beneficio di compleanno", couponId: "birthday-template", daysBefore: 0, daysAfter: 1 });
    await f.service.runBirthdays("store-a");
    const admission = f.options.admit.mock.calls.find(([, id]) => id.startsWith("birthday:"));
    expect(admission).toBeTruthy();
    await choose(f.service, alice, "store-a", { birthday: { expected: { consent: true, dayMonth: "04/12" }, value: null } });
    f.setTime("2026-12-04T09:00:00Z"); await f.service.dispatch("store-a", admission![1]);
    expect(f.sender.send).not.toHaveBeenCalled();
    expect(await f.service.preferences(alice, "store-a")).toMatchObject({ email: true, push: false });
  });

  it("disattivazione e nuovo orario non modificano il messaggio già programmato all'orario personalizzato", async () => {
    const f = fixture(); f.setTime("2026-12-04T08:00:00Z");
    await choose(f.service, alice, "store-a", { birthday: { expected: null, value: { consent: true, dayMonth: "04/12" } } });
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true } });
    await f.service.saveAutomation(admin, "store-a", { birthdaySendTime: { expected: "10:00", value: "14:15" } });
    const initial = await f.service.birthday(admin, "store-a");
    const configured = await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Buon compleanno", body: "Il beneficio di compleanno", couponId: "birthday-template", daysBefore: 0, daysAfter: 1 });
    await f.service.runBirthdays("store-a");
    expect(f.coupons.assign).toHaveBeenCalledTimes(1); expect(f.sender.send).not.toHaveBeenCalled();
    const admission = f.options.admit.mock.calls.find(([, id]) => id.startsWith("birthday:"));
    expect(admission?.[2]).toBe("2026-12-04T13:15:00.000Z");
    await f.service.saveBirthday(admin, "store-a", { ...configured, enabled: false });
    await f.service.saveAutomation(admin, "store-a", { birthdaySendTime: { expected: "14:15", value: "18:00" } });
    f.setTime("2026-12-04T13:14:59Z"); await f.service.dispatch("store-a", admission![1]);
    expect(f.sender.send).not.toHaveBeenCalled();
    f.setTime("2026-12-04T13:15:00Z"); await f.service.dispatch("store-a", admission![1]);
    expect(f.sender.send).toHaveBeenCalledTimes(1); expect(f.coupons.assign).toHaveBeenCalledTimes(1);
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ type: "birthday", status: "sent", scheduledAt: "2026-12-04T13:15:00.000Z" }));
  });

  it("esecuzione dopo la finestra salta il messaggio conservando il coupon già assegnato", async () => {
    const f = fixture(); f.setTime("2026-12-04T08:00:00Z");
    await choose(f.service, alice, "store-a", { birthday: { expected: null, value: { consent: true, dayMonth: "04/12" } } });
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true } });
    const initial = await f.service.birthday(admin, "store-a");
    await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Buon compleanno", body: "Il beneficio di compleanno", couponId: "birthday-template", daysBefore: 0, daysAfter: 0 });
    await f.service.runBirthdays("store-a"); expect(f.coupons.assign).toHaveBeenCalledTimes(1);
    const admission = f.options.admit.mock.calls.find(([, id]) => id.startsWith("birthday:"));
    expect(admission).toBeTruthy();
    f.setTime("2026-12-05T09:00:00Z"); await f.service.dispatch("store-a", admission![1]);
    expect(f.sender.send).not.toHaveBeenCalled(); expect(f.coupons.assign).toHaveBeenCalledTimes(1);
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ type: "birthday", status: "skipped" }));
  });
  it("un rifiuto riconciliato dopo la scadenza non attiva il secondo canale", async () => {
    const f = fixture(); f.setTime("2026-12-04T08:00:00Z");
    await choose(f.service, alice, "store-a", { birthday: { expected: null, value: { consent: true, dayMonth: "04/12" } } });
    await choose(f.service, alice, "store-a", { push: { expected: false, value: true }, email: { expected: false, value: true } });
    const initial = await f.service.birthday(admin, "store-a");
    await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Buon compleanno", body: "Il beneficio di compleanno", couponId: "birthday-template", daysBefore: 0, daysAfter: 0 });
    await f.service.runBirthdays("store-a"); expect(f.coupons.assign).toHaveBeenCalledTimes(1);
    const admission = f.options.admit.mock.calls.find(([, id]) => id.startsWith("birthday:"));
    expect(admission).toBeTruthy();
    f.setTime(admission![2]);
    f.sender.send.mockRejectedValueOnce(new Error("Risposta persa"));
    await f.service.dispatch("store-a", admission![1]);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
    f.sender.reconcile.mockResolvedValueOnce("rejected");
    f.setTime("2026-12-05T09:00:00Z");
    await f.service.dispatch("store-a", admission![1]);
    expect(f.sender.reconcile).toHaveBeenCalledTimes(1);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(await f.service.automationDeliveries(admin, "store-a")).toContainEqual(expect.objectContaining({ type: "birthday", status: "skipped" }));
  });
});
