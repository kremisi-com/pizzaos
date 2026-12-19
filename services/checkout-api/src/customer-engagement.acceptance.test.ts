// @vitest-environment node
// Independent acceptance tests: approved requirements/public contracts only.
import { describe, expect, it, vi } from "vitest";
import type { CustomerAccountProfile, IndividualActor } from "@pizzaos/domain";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";
import { createCustomerEngagementService, createMemoryEngagementRepository } from "./customer-engagement";
import type { CustomerCampaignSender, CustomerEngagementOptions } from "./customer-engagement";

const alice: IndividualActor = { id: "alice", name: "Alice", email: "alice@example.test" };
const bob: IndividualActor = { id: "bob", name: "Bob", email: "bob@example.test" };
const admin: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
function fixture(birthDate: string | null = null) {
  let time = new Date("2027-02-28T12:00:00Z");
  const profile: CustomerAccountProfile = { name: alice.name, email: alice.email, phone: "3331111111", birthDate, birthdayStores: birthDate ? ["store-a"] : [], billing: null };
  const profiles = createCustomerProfileService({ repository: createMemoryCustomerProfiles({ alice: profile }), now: () => time });
  const outcomes: ("sent" | "rejected" | "uncertain")[] = [];
  const reconciled: ("sent" | "rejected" | "uncertain")[] = [];
  const sender = {
    available: vi.fn<CustomerCampaignSender["available"]>(async () => true),
    send: vi.fn<CustomerCampaignSender["send"]>(async () => outcomes.shift() ?? "sent"),
    reconcile: vi.fn<CustomerCampaignSender["reconcile"]>(async () => reconciled.shift() ?? "uncertain")
  };
  const assigned = new Map<string, { customerId: string; startsAt?: string; endsAt?: string }>();
  const coupons = {
    list: vi.fn(async () => []),
    assign: vi.fn(async (_actor: IndividualActor, _storeId: string, _couponId: string, customerId: string, requestId: string, window?: { startsAt: string; endsAt: string }) => {
      assigned.set(requestId, { customerId, ...window });
    })
  };
  const directory = {
    authorize: vi.fn(async (actor: IndividualActor | null, storeId: string) => {
      if (!actor) throw Object.assign(new Error("Accedi"), { code: "unauthorized" });
      if (actor.id !== admin.id || storeId !== "store-a") throw Object.assign(new Error("Non autorizzato"), { code: "forbidden" });
    }),
    customers: vi.fn(async (storeId: string) => storeId === "store-a" ? [alice, bob] : []),
    store: vi.fn(async () => ({ timeZone: "Europe/Rome" })),
    customer: vi.fn(async (id: string) => [alice, bob].find(customer => customer.id === id) ?? null)
  };
  const admit = vi.fn<CustomerEngagementOptions["admit"]>(async () => undefined);
  const service = createCustomerEngagementService({ repository: createMemoryEngagementRepository(), profiles, directory, coupons, sender, admit, now: () => time });
  async function campaign(scheduledAt: string | null = null) {
    return service.saveCampaign(admin, "store-a", { title: "Offerta", body: "Contenuto scelto dal gestore", customerIds: [alice.id], couponId: null, scheduledAt });
  }
  return { service, profiles, sender, outcomes, reconciled, assigned, coupons, directory, admit, campaign, setTime: (value: string) => { time = new Date(value); } };
}

describe("comunicazioni e campagne: contratto indipendente", () => {
  it("preferenze inizialmente disattivate, isolate per account e sede, aggiornabili indipendentemente", async () => {
    const f = fixture();
    expect(await f.service.preferences(alice, "store-a")).toEqual({ email: false, push: false });
    await Promise.all([
      f.service.savePreferences(alice, "store-a", { email: { expected: false, value: true } }),
      f.service.savePreferences(alice, "store-a", { push: { expected: false, value: true } })
    ]);
    expect(await f.service.preferences(alice, "store-a")).toEqual({ email: true, push: true });
    expect(await f.service.preferences(bob, "store-a")).toEqual({ email: false, push: false });
    expect(await f.service.preferences(alice, "store-b")).toEqual({ email: false, push: false });
    await expect(f.service.preferences(null, "store-a")).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("rifiuta un expected obsoleto senza riscrivere il consenso corrente", async () => {
    const f = fixture();
    await f.service.savePreferences(alice, "store-a", { email: { expected: false, value: true } });
    await expect(f.service.savePreferences(alice, "store-a", { email: { expected: false, value: false } })).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await f.service.preferences(alice, "store-a")).toEqual({ email: true, push: false });
  });

  it("nega directory e campagne a clienti e operatori di altra sede", async () => {
    const f = fixture();
    await expect(f.service.customers(alice, "store-a")).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.service.customers(admin, "store-b")).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.service.campaigns(null, "store-a")).rejects.toMatchObject({ code: "unauthorized" });
    const customers = await f.service.customers(admin, "store-a");
    expect(customers.map(customer => customer.id).sort()).toEqual(["alice", "bob"]);
  });

  it("rilegge la revoca prima dell'invio programmato e non invia al cliente disiscritto", async () => {
    const f = fixture();
    await f.service.savePreferences(alice, "store-a", { email: { expected: false, value: true } });
    const campaign = await f.campaign("2027-03-01T10:00:00Z");
    const preview = await f.service.preview(admin, "store-a", campaign.id);
    expect(preview).toContainEqual(expect.objectContaining({ customerId: alice.id, channel: "email" }));
    await f.service.send(admin, "store-a", campaign.id, campaign.revision, "send-1");
    await f.service.savePreferences(alice, "store-a", { email: { expected: true, value: false } });
    f.setTime("2027-03-01T10:01:00Z");
    await f.service.dispatch("store-a", campaign.id);
    expect(f.sender.send).not.toHaveBeenCalled();
  });

  it("usa email poi push soltanto dopo un rifiuto certo senza duplicare ai retry", async () => {
    const f = fixture();
    await f.service.savePreferences(alice, "store-a", { email: { expected: false, value: true }, push: { expected: false, value: true } });
    const campaign = await f.campaign();
    f.outcomes.push("rejected", "sent");
    await f.service.send(admin, "store-a", campaign.id, campaign.revision, "send-1");
    await f.service.dispatch("store-a", campaign.id);
    await f.service.dispatch("store-a", campaign.id);
    expect(f.sender.send.mock.calls.map(([input]) => input.channel)).toEqual(["email", "push"]);
    expect(new Set(f.sender.send.mock.calls.map(([input]) => input.key)).size).toBe(2);
  });

  it("non passa a push dopo un invio incerto e riconcilia la consegna prima di riprovare", async () => {
    const f = fixture();
    await f.service.savePreferences(alice, "store-a", { email: { expected: false, value: true }, push: { expected: false, value: true } });
    const campaign = await f.campaign();
    f.outcomes.push("uncertain");
    f.reconciled.push("uncertain", "sent");
    await f.service.send(admin, "store-a", campaign.id, campaign.revision, "send-1");
    await f.service.dispatch("store-a", campaign.id);
    await f.service.dispatch("store-a", campaign.id);
    await f.service.dispatch("store-a", campaign.id);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(f.sender.send.mock.calls[0]?.[0].channel).toBe("email");
    expect(f.sender.reconcile).toHaveBeenCalled();
    const delivery = await f.service.preview(admin, "store-a", campaign.id);
    expect(delivery).toContainEqual(expect.objectContaining({ customerId: alice.id, status: "sent" }));
  });

  it("non ammette l'invio con revisione obsoleta e ripete la stessa richiesta senza duplicare il job", async () => {
    const f = fixture();
    const campaign = await f.campaign();
    await expect(f.service.send(admin, "store-a", campaign.id, campaign.revision + 1, "stale")).rejects.toMatchObject({ code: "revision_conflict" });
    const first = await f.service.send(admin, "store-a", campaign.id, campaign.revision, "send-1");
    const replay = await f.service.send(admin, "store-a", campaign.id, campaign.revision, "send-1");
    expect(replay.id).toBe(first.id);
    expect(f.admit).toHaveBeenCalledTimes(1);
  });

  it("il consenso marketing non rende visibile il compleanno né abilita il beneficio per una sede non autorizzata", async () => {
    const f = fixture();
    await f.profiles.save(alice, { birthDate: { expected: null, value: "28/02" }, birthdayForPizzaOS: { expected: false, value: true }, birthdayStores: { expected: [], value: ["store-b"] } });
    await f.service.savePreferences(alice, "store-a", { email: { expected: false, value: true }, push: { expected: false, value: true } });
    const initial = await f.service.birthday(admin, "store-a");
    await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Compleanno", body: "Il beneficio di compleanno", couponId: "birthday-coupon", daysBefore: 0, daysAfter: 2 });
    const entry = async () => (await f.service.customers(admin, "store-a")).find(item => item.id === alice.id);
    expect(await entry()).toMatchObject({ birthDate: null });
    await f.service.runBirthdays("store-a");
    expect(f.coupons.assign).not.toHaveBeenCalled();
    expect(f.sender.send).not.toHaveBeenCalled();
    await f.profiles.save(alice, { birthdayStores: { expected: ["store-b"], value: ["store-b", "store-a"] } });
    expect(await entry()).toMatchObject({ birthDate: "28/02" });
    await f.service.runBirthdays("store-a");
    expect(f.assigned.size).toBe(1);
  });

  it("assegna il compleanno del 29 febbraio il 28 negli anni non bisestili, una sola volta", async () => {
    const f = fixture("29/02");
    await f.service.savePreferences(alice, "store-a", { email: { expected: false, value: true } });
    const initial = await f.service.birthday(admin, "store-a");
    await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Compleanno", body: "Il beneficio di compleanno", couponId: "birthday-coupon", daysBefore: 0, daysAfter: 2 });
    await f.service.runBirthdays("store-a");
    await f.service.runBirthdays("store-a");
    expect(f.assigned.size).toBe(1);
    const assignment = [...f.assigned.values()][0];
    expect(assignment?.customerId).toBe(alice.id);
    expect(assignment?.startsAt).toBeTruthy();
    expect(assignment?.endsAt).toBeTruthy();
  });

  it("iscrizione tardiva assegna dentro la finestra senza allungarla, nessun beneficio senza canale", async () => {
    const f = fixture("28/02");
    const initial = await f.service.birthday(admin, "store-a");
    await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Compleanno", body: "Il beneficio di compleanno", couponId: "birthday-coupon", daysBefore: 1, daysAfter: 2 });
    await f.service.runBirthdays("store-a");
    expect(f.assigned.size).toBe(0);
    f.setTime("2027-03-01T12:00:00Z");
    await f.service.savePreferences(alice, "store-a", { push: { expected: false, value: true } });
    await f.service.runBirthdays("store-a");
    const first = [...f.assigned.values()][0];
    expect(first?.endsAt).toBeTruthy();
    f.setTime("2027-03-02T12:00:00Z");
    await f.service.runBirthdays("store-a");
    expect(f.assigned.size).toBe(1);
    expect([...f.assigned.values()][0]?.endsAt).toBe(first?.endsAt);
  });
});
