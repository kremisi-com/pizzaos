// @vitest-environment node
// Test indipendenti dai requisiti e dal contratto pubblico della campagna.
import { choose } from "./customer-engagement/preferences.test-fixture";
import { describe, expect, it, vi } from "vitest";
import type { CustomerCampaignInput, IndividualActor } from "@pizzaos/domain";
import { createCustomerEngagementService, createMemoryEngagementRepository } from "./customer-engagement";
import type { CustomerCampaignSender, CustomerEngagementOptions } from "./customer-engagement";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";
import { OrderingError } from "./ordering-service";
import { customer, operator, otherCustomer } from "./promotions/promotions.test-fixture";

const storeId = "store-a";
const promotionId = "promo-pizze";
const promotionUrl = "https://ordina.example.test/ordina/promozioni/promo-pizze?sede=store-a&campagna=1";

function setup() {
  let now = new Date("2030-01-01T12:00:00Z");
  let promotion: Awaited<ReturnType<NonNullable<CustomerEngagementOptions["campaignPromotion"]>>> = {
    destinationKey: "destinazione-approvata",
    url: promotionUrl,
  };
  let endsAt = new Date("2030-01-02T00:00:00Z");
  let authorized = true;
  const customers = [customer, otherCustomer];
  const sender = {
    available: vi.fn<CustomerCampaignSender["available"]>(async () => true),
    send: vi.fn<CustomerCampaignSender["send"]>(async () => "sent"),
    reconcile: vi.fn<CustomerCampaignSender["reconcile"]>(async () => "uncertain"),
  };
  const admit = vi.fn<CustomerEngagementOptions["admit"]>(async () => undefined);
  const campaignPromotion: NonNullable<CustomerEngagementOptions["campaignPromotion"]> = async (id, promoId, at) =>
    id === storeId && promoId === promotionId && at < endsAt ? promotion : null;
  const service = createCustomerEngagementService({
    repository: createMemoryEngagementRepository(() => true),
    profiles: createCustomerProfileService({ repository: createMemoryCustomerProfiles(), now: () => now }),
    directory: {
      authorize: async actor => {
        if (!authorized || actor.id !== operator.id) throw new OrderingError("forbidden", "Non autorizzato");
      },
      customers: async () => customers,
      customer: async id => customers.find(item => item.id === id) ?? null,
      store: async () => ({ timeZone: "Europe/Rome" }),
    },
    coupons: { list: async () => [], assign: async () => undefined },
    sender, admit, campaignPromotion, now: () => now,
  });
  const base: CustomerCampaignInput = {
    requestId: "bozza-promozione",
    title: "Pizze della casa",
    body: "Scopri le pizze disponibili oggi",
    customerIds: [customer.id],
    couponId: null,
    scheduledAt: null,
  };
  const draft = (changes: Partial<CustomerCampaignInput> = {}, id = storeId) =>
    service.saveCampaign(operator, id, { ...base, promotionId, channels: ["email", "push"], ...changes });
  const consent = (actor: IndividualActor, email: boolean, push: boolean, id = storeId) =>
    choose(service, actor, id, { email: { expected: false, value: email }, push: { expected: false, value: push } });

  return { service, sender, admit, draft, consent, base,
    setTime: (value: string) => { now = new Date(value); },
    setEnd: (value: string) => { endsAt = new Date(value); },
    changePromotion: () => { promotion = { destinationKey: "destinazione-modificata", url: promotionUrl }; },
    suspendPromotion: () => { promotion = null; },
    revokeRole: () => { authorized = false; },
  };
}

describe("campagne collegate a promozioni", () => {
  it.each([
    { label: "omessi", channels: undefined },
    { label: "vuoti", channels: [] },
    { label: "duplicati", channels: ["push", "push"] },
    { label: "sconosciuti", channels: ["sms"] },
  ])("rifiuta i canali $label per una promozione collegata", async ({ channels }) => {
    const f = setup();
    await expect(f.draft({ channels: channels as CustomerCampaignInput["channels"] })).rejects.toMatchObject({ code: "invalid_input" });
    expect(f.admit).not.toHaveBeenCalled();
  });

  it("salta chi ha dato soltanto consenso email quando viene scelta solo push", async () => {
    const f = setup();
    await f.consent(customer, true, false);
    await f.consent(otherCustomer, true, true);
    await f.consent(customer, false, true, "store-b");
    const draft = await f.draft({ customerIds: [customer.id, otherCustomer.id], channels: ["push"] });

    expect(await f.service.preview(operator, storeId, draft.id)).toEqual(expect.arrayContaining([
      expect.objectContaining({ customerId: customer.id, channel: null, status: "skipped" }),
      expect.objectContaining({ customerId: otherCustomer.id, channel: "push", status: "eligible" }),
    ]));
    expect(f.admit).not.toHaveBeenCalled();
    await f.service.send(operator, storeId, draft.id, draft.revision, "conferma");
    await f.service.dispatch(storeId, draft.id);

    expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(f.sender.send).toHaveBeenCalledWith(expect.objectContaining({
      channel: "push",
      customer: otherCustomer,
      title: draft.title,
      body: draft.body,
      promotion: { id: promotionId, url: promotionUrl },
    }));
  });

  it("usa prima email anche con push elencata per prima e passa a push dopo un rifiuto certo", async () => {
    const f = setup();
    await f.consent(customer, true, true);
    const draft = await f.draft({ channels: ["push", "email"] });
    f.sender.send.mockResolvedValueOnce("rejected").mockResolvedValueOnce("sent");
    await f.service.send(operator, storeId, draft.id, draft.revision, "conferma");
    await f.service.dispatch(storeId, draft.id);
    await f.service.dispatch(storeId, draft.id);
    expect(f.sender.send.mock.calls.map(([delivery]) => delivery.channel)).toEqual(["email", "push"]);
    expect(new Set(f.sender.send.mock.calls.map(([delivery]) => delivery.key)).size).toBe(2);
  });

  it("in assenza di canali mantiene il comportamento storico delle campagne senza collegamento", async () => {
    const f = setup();
    await f.consent(customer, false, true);
    const draft = await f.service.saveCampaign(operator, storeId, f.base);
    await f.service.send(operator, storeId, draft.id, draft.revision, "conferma");
    await f.service.dispatch(storeId, draft.id);
    expect(f.sender.send.mock.calls.map(([delivery]) => delivery.channel)).toEqual(["push"]);
  });

  it("mantiene precondizioni e chiavi stabili della bozza e della conferma", async () => {
    const f = setup();
    const draft = await f.draft({ channels: ["push"] });
    expect((await f.draft({ channels: ["push"] })).id).toBe(draft.id);
    await expect(f.draft({ channels: ["email"] })).rejects.toMatchObject({ code: "revision_conflict" });
    await expect(f.service.send(operator, storeId, draft.id, draft.revision + 1, "conferma-superata")).rejects.toMatchObject({ code: "revision_conflict" });
    const first = await f.service.send(operator, storeId, draft.id, draft.revision, "conferma");
    const recovered = await f.service.send(operator, storeId, draft.id, draft.revision, "conferma");
    expect(recovered).toMatchObject({ id: first.id, channels: ["push"], promotionId });
    expect(f.admit).toHaveBeenCalledTimes(1);
  });

  it("rifiuta la destinazione di un'altra sede e una promozione scaduta all'orario programmato", async () => {
    const f = setup();
    async function confirm(changes: Partial<CustomerCampaignInput>, id = storeId) {
      const draft = await f.draft(changes, id);
      return f.service.send(operator, id, draft.id, draft.revision, "conferma");
    }
    await expect(confirm({}, "store-b")).rejects.toBeTruthy();
    await expect(confirm({ scheduledAt: "2030-01-02T12:00:00Z" })).rejects.toBeTruthy();
    expect(f.admit).not.toHaveBeenCalled();
    expect(f.sender.send).not.toHaveBeenCalled();
  });

  it.each(["modificata", "sospesa", "scaduta", "ruolo revocato", "consenso revocato"])("non invia se prima del claim cambia una precondizione (%s)", async change => {
    const f = setup();
    await f.consent(customer, true, false);
    const draft = await f.draft({ channels: ["email"], scheduledAt: "2030-01-01T14:00:00Z" });
    await f.service.send(operator, storeId, draft.id, draft.revision, "conferma");
    if (change === "modificata") f.changePromotion();
    if (change === "sospesa") f.suspendPromotion();
    if (change === "scaduta") f.setEnd("2030-01-01T13:00:00Z");
    if (change === "ruolo revocato") f.revokeRole();
    if (change === "consenso revocato") await choose(f.service, customer, storeId, { email: { expected: true, value: false } });
    f.setTime("2030-01-01T14:01:00Z");
    await f.service.dispatch(storeId, draft.id);
    expect(f.sender.send).not.toHaveBeenCalled();
  });

  it("due worker non duplicano l'invio incerto e lo riconciliano con la stessa chiave dopo la sospensione", async () => {
    const f = setup();
    await f.consent(customer, true, true);
    const draft = await f.draft();
    await f.service.send(operator, storeId, draft.id, draft.revision, "conferma");
    f.sender.send.mockResolvedValue("uncertain");
    await Promise.all([
      f.service.dispatch(storeId, draft.id),
      f.service.dispatch(storeId, draft.id),
    ]);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
    const [delivery] = f.sender.send.mock.calls[0];
    expect(delivery.channel).toBe("email");

    f.suspendPromotion();
    f.sender.reconcile.mockClear();
    f.sender.reconcile.mockResolvedValue("sent");
    await f.service.dispatch(storeId, draft.id);
    expect(f.sender.reconcile).toHaveBeenCalledWith(delivery.key);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(await f.service.preview(operator, storeId, draft.id)).toContainEqual(
      expect.objectContaining({ customerId: customer.id, channel: "email", status: "sent" }),
    );
  });
});
