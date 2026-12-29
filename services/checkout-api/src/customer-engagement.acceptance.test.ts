// @vitest-environment node
// Independent acceptance tests: approved requirements/public contracts only.
import { choose } from "./customer-engagement/preferences.test-fixture";
import { describe, expect, it, vi } from "vitest";
import type { CustomerAccountProfile, IndividualActor } from "@pizzaos/domain";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";
import { createCustomerEngagementService, createMemoryEngagementRepository } from "./customer-engagement";
import type { CustomerCampaignSender, CustomerEngagementOptions } from "./customer-engagement";

const alice: IndividualActor = { id: "alice", name: "Alice", email: "alice@example.test" };
const bob: IndividualActor = { id: "bob", name: "Bob", email: "bob@example.test" };
const admin: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
function fixture(completed: boolean | (() => boolean) = true) {
  let time = new Date("2027-02-28T12:00:00Z");
  const profile: CustomerAccountProfile = { name: alice.name, email: alice.email, phone: "3331111111", billing: null };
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
  const service = createCustomerEngagementService({ repository: createMemoryEngagementRepository(() => typeof completed === "boolean" ? completed : completed()), profiles, directory, coupons, sender, admit, now: () => time });
  async function campaign(scheduledAt: string | null = null) {
    return service.saveCampaign(admin, "store-a", { title: "Offerta", body: "Contenuto scelto dal gestore", customerIds: [alice.id], couponId: null, scheduledAt });
  }
  return { service, profiles, sender, outcomes, reconciled, assigned, coupons, directory, admit, campaign, setTime: (value: string) => { time = new Date(value); } };
}

describe("comunicazioni e campagne: contratto indipendente", () => {
  it("nega invito e scrittura senza completamento, respinge marketing autonomo, account diverso e versioni superate", async () => {
    const f = fixture(false);
    const command = { version: 1 as const, revision: 0, customerId: alice.id, storeId: "store-a", email: { expected: false, value: true } };
    expect(await f.service.preferences(alice, "store-a")).toMatchObject({ eligible: false, answered: false, profiling: false, pizzaosMarketing: false, birthday: null });
    await expect(f.service.savePreferences(alice, "store-a", command)).rejects.toMatchObject({ code: "forbidden" });
    const { service } = fixture();
    for (const extra of [{ pizzaosMarketing: { expected: false, value: true } }, { customerId: bob.id }, { storeId: "store-b" }, { version: 2 },
      ...["31/04", "29/02/2000", "00/12", "30/02", "1/2"].map(dayMonth => ({ birthday: { expected: null, value: { dayMonth, consent: true } } })),
      { birthday: { expected: null, value: { dayMonth: "29/02", consent: false } } }]) {
      const forged: unknown = { ...command, ...extra };
      await expect(service.savePreferences(alice, "store-a", forged as import("@pizzaos/domain").StoreMarketingCommand)).rejects.toThrow();
    }
    expect(await service.preferences(alice, "store-a")).toMatchObject({ revision: 0, email: false, birthday: null });
  });

  it.each([true, false])("la prima risposta %s non viene ribaltata da un invito arretrato", async first => {
    const { service } = fixture();
    const command = (email: boolean) => ({ version: 1 as const, revision: 0, customerId: alice.id, storeId: "store-a",
      email: { expected: false, value: email }, answered: { expected: false, value: true } });
    await service.savePreferences(alice, "store-a", command(first));
    await expect(service.savePreferences(alice, "store-a", command(!first))).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await service.savePreferences(alice, "store-a", command(first))).toMatchObject({ revision: 1, email: first });
  });

  it("non duplica la prova, conserva campi indipendenti e impedisce replay dopo revoca", async () => {
    const { service } = fixture();
    const meta = { version: 1 as const, revision: 0, customerId: alice.id, storeId: "store-a" };
    const grant = { ...meta, email: { expected: false, value: true } };
    await service.savePreferences(alice, "store-a", grant);
    expect(await service.savePreferences(alice, "store-a", grant)).toMatchObject({ answered: true, revision: 1 });
    await service.savePreferences(alice, "store-a", { ...meta, push: { expected: false, value: true } });
    await choose(service, alice, "store-a", { email: { expected: true, value: false } });
    await expect(service.savePreferences(alice, "store-a", { ...grant, profiling: { expected: false, value: true } })).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await service.preferences(alice, "store-a")).toMatchObject({ email: false, push: true, profiling: false, revision: 3 });
  });

  it("correzione e revoca in A non aggiornano il giorno in B e il rifiuto resta registrato", async () => {
    const { service } = fixture();
    expect(await choose(service, alice, "store-a", { answered: { expected: false, value: true } })).toMatchObject({ answered: true, email: false, push: false });
    expect(await service.preferences(alice, "store-b")).toMatchObject({ answered: false });
    const birthday = { consent: true as const, dayMonth: "29/02" };
    for (const id of ["store-a", "store-b"]) await choose(service, alice, id, { birthday: { expected: null, value: birthday } });
    await service.correctBirthDate(admin, "store-a", alice.id, { revision: 2, expected: "29/02", value: "01/03" });
    await expect(service.correctBirthDate(admin, "store-a", alice.id, { revision: 2, expected: "29/02", value: "02/03" })).rejects.toMatchObject({ code: "revision_conflict" });
    await choose(service, alice, "store-a", { birthday: { expected: { ...birthday, dayMonth: "01/03" }, value: null } });
    expect((await service.preferences(alice, "store-b")).birthday).toEqual(birthday);
    await expect(service.correctBirthDate(admin, "store-a", alice.id, { revision: 4, expected: null, value: "01/03" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("un operatore non sovrascrive una nuova concessione con lo stesso giorno", async () => {
    const { service } = fixture();
    const birthday = { consent: true as const, dayMonth: "29/02" };
    await choose(service, alice, "store-a", { birthday: { expected: null, value: birthday } });
    const [entry] = await service.customers(admin, "store-a");
    await choose(service, alice, "store-a", { birthday: { expected: birthday, value: null } });
    await choose(service, alice, "store-a", { birthday: { expected: null, value: birthday } });
    await expect(service.correctBirthDate(admin, "store-a", alice.id, { revision: entry.birthdayRevision, expected: "29/02", value: "01/03" })).rejects.toMatchObject({ code: "revision_conflict" });
  });

  it("permette la revoca anche dopo la rimozione dello storico ordini", async () => {
    let retained = true;
    const { service } = fixture(() => retained);
    await choose(service, alice, "store-a", { email: { expected: false, value: true } });
    retained = false;
    expect(await choose(service, alice, "store-a", { email: { expected: true, value: false } })).toMatchObject({ email: false });
  });

  it("preferenze inizialmente disattivate, isolate per account e sede, aggiornabili indipendentemente", async () => {
    const f = fixture();
    expect(await f.service.preferences(alice, "store-a")).toMatchObject({ email: false, push: false });
    await Promise.all([
      choose(f.service, alice, "store-a", { email: { expected: false, value: true } }),
      choose(f.service, alice, "store-a", { push: { expected: false, value: true } })
    ]);
    expect(await f.service.preferences(alice, "store-a")).toMatchObject({ email: true, push: true });
    expect(await f.service.preferences(bob, "store-a")).toMatchObject({ email: false, push: false });
    expect(await f.service.preferences(alice, "store-b")).toMatchObject({ email: false, push: false });
    await expect(f.service.preferences(null, "store-a")).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("rifiuta un expected obsoleto senza riscrivere il consenso corrente", async () => {
    const f = fixture();
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true } });
    await expect(choose(f.service, alice, "store-a", { email: { expected: false, value: false } })).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await f.service.preferences(alice, "store-a")).toMatchObject({ email: true, push: false });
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
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true } });
    const campaign = await f.campaign("2027-03-01T10:00:00Z");
    const preview = await f.service.preview(admin, "store-a", campaign.id);
    expect(preview).toContainEqual(expect.objectContaining({ customerId: alice.id, channel: "email" }));
    await f.service.send(admin, "store-a", campaign.id, campaign.revision, "send-1");
    await choose(f.service, alice, "store-a", { email: { expected: true, value: false } });
    f.setTime("2027-03-01T10:01:00Z");
    await f.service.dispatch("store-a", campaign.id);
    expect(f.sender.send).not.toHaveBeenCalled();
  });

  it("usa email poi push soltanto dopo un rifiuto certo senza duplicare ai retry", async () => {
    const f = fixture();
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true }, push: { expected: false, value: true } });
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
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true }, push: { expected: false, value: true } });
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
    await choose(f.service, alice, "store-b", { birthday: { expected: null, value: { consent: true, dayMonth: "28/02" } } });
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true }, push: { expected: false, value: true } });
    const initial = await f.service.birthday(admin, "store-a");
    await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Compleanno", body: "Il beneficio di compleanno", couponId: "birthday-coupon", daysBefore: 0, daysAfter: 2 });
    const entry = async () => (await f.service.customers(admin, "store-a")).find(item => item.id === alice.id);
    expect(await entry()).toMatchObject({ birthDate: null });
    await f.service.runBirthdays("store-a");
    expect(f.coupons.assign).not.toHaveBeenCalled();
    expect(f.sender.send).not.toHaveBeenCalled();
    await choose(f.service, alice, "store-a", { birthday: { expected: null, value: { consent: true, dayMonth: "28/02" } } });
    expect(await entry()).toMatchObject({ birthDate: "28/02" });
    await f.service.runBirthdays("store-a");
    expect(f.assigned.size).toBe(1);
  });

  it("assegna il compleanno del 29 febbraio il 28 negli anni non bisestili, una sola volta", async () => {
    const f = fixture();
    await choose(f.service, alice, "store-a", { birthday: { expected: null, value: { consent: true, dayMonth: "29/02" } } });
    await choose(f.service, alice, "store-a", { email: { expected: false, value: true } });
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
    const f = fixture();
    await choose(f.service, alice, "store-a", { birthday: { expected: null, value: { consent: true, dayMonth: "28/02" } } });
    const initial = await f.service.birthday(admin, "store-a");
    await f.service.saveBirthday(admin, "store-a", { ...initial, enabled: true, title: "Compleanno", body: "Il beneficio di compleanno", couponId: "birthday-coupon", daysBefore: 1, daysAfter: 2 });
    await f.service.runBirthdays("store-a");
    expect(f.assigned.size).toBe(0);
    f.setTime("2027-03-01T12:00:00Z");
    await choose(f.service, alice, "store-a", { push: { expected: false, value: true } });
    await f.service.runBirthdays("store-a");
    const first = [...f.assigned.values()][0];
    expect(first?.endsAt).toBeTruthy();
    f.setTime("2027-03-02T12:00:00Z");
    await f.service.runBirthdays("store-a");
    expect(f.assigned.size).toBe(1);
    expect([...f.assigned.values()][0]?.endsAt).toBe(first?.endsAt);
  });
});
