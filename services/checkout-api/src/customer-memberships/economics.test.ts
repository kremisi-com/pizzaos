// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CustomerPlanInput } from "@pizzaos/domain";
import { createCustomerMembershipService, type MembershipProvider, type MembershipProviderState } from "./index";
import { cart, coupon, customer, fixture, operator, otherCustomer, root } from "../promotions/promotions.test-fixture";
import { createGroupOrderingService } from "../group/group-service";

const offer: CustomerPlanInput = { name: "Offerta configurata", priceCents: 1500, months: 1, recurring: false, kind: "percent", value: 1000, productIds: [], orderLimit: 1 };
async function setup(input = offer) {
  const f = await fixture();
  const remote = { reference: "provider-membership", status: "active" as const, startsAt: "2030-01-01T11:00:00Z", endsAt: "2030-02-01T11:00:00Z", cancelAtPeriodEnd: !input.recurring };
  const provider: MembershipProvider = { create: async () => ({ ...remote }), read: async () => ({ ...remote }), cancel: async () => ({ ...remote, cancelAtPeriodEnd: true }), refund: async () => ({ ...remote, status: "refunded" }) };
  const memberships = createCustomerMembershipService({ repository: f.repository, provider, superadminEmails: [root.email], now: f.options.now });
  const draft = await memberships.savePlan(operator, "store-a", input); const plan = await memberships.publish(operator, "store-a", draft.id, draft.revision);
  await memberships.purchase(customer, "store-a", plan.id, "purchase-membership");
  return { ...f, memberships, membershipProvider: provider, membershipRemote: remote };
}
describe("economia autorevole dei piani", () => {
  it("applica piano automaticamente prima di coupon, lasciando consegna e clienti estranei invariati", async () => {
    const f = await setup();
    await f.promotions.saveCoupon(operator, "store-a", coupon({ kind: "percent", value: 1000 }));
    const selected = cart({ mode: "delivery", address: { text: "Indirizzo confermato", latitude: 45, longitude: 9 }, benefits: { couponCodes: ["SCONTO"], redeemReward: false } });
    const priced = await f.service.quote(selected, customer);
    expect(priced).toMatchObject({ subtotalCents: 1620, deliveryCents: 200, totalCents: 1820, promotions: { discountCents: 380, membership: { discountCents: 200 }, coupons: [{ discountCents: 180 }] } });
    expect((await f.service.quote(cart(), otherCustomer)).subtotalCents).toBe(2000);
    expect((await f.service.quote(cart(), customer)).subtotalCents).toBe(1800);
    expect((await f.memberships.current(customer, "store-a"))?.heldOrders).toBe(0);
  });
  it("limita lo sconto fisso ai prodotti ammessi, con ripartizione esatta in centesimi", async () => {
    const f = await setup({ ...offer, kind: "fixed", value: 1000, productIds: ["b"] });
    const quote = await f.service.quote(cart({ lines: [...cart().lines, { productId: "b", quantity: 1, optionIds: [], notes: "" }] }), customer);
    expect(quote).toMatchObject({ subtotalCents: 2000, promotions: { membership: { discountCents: 800 }, lines: [{ productId: "a", netCents: 2000 }, { productId: "b", netCents: 0 }] } });
  });
  it("serializza l'ultimo utilizzo, lo impegna nel pending e lo restituisce una volta all'annullamento", async () => {
    const f = await setup(); const first = await f.checkoutInput(cart(), "card"); const second = await f.checkoutInput(cart(), "card");
    const attempts = await Promise.allSettled([f.service.checkout(customer, first), f.service.checkout(customer, second)]);
    expect(attempts.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect((await f.memberships.current(customer, "store-a"))).toMatchObject({ heldOrders: 1, usedOrders: 0 });
    const accepted = attempts.find(result => result.status === "fulfilled"); if (!accepted || accepted.status !== "fulfilled") throw new Error("Nessun ordine");
    if (!accepted.value.order.providerIntentId) throw new Error("Nessun intento");
    f.payments.settle(accepted.value.order.providerIntentId, "failed");
    await f.service.reconcile(customer, accepted.value.order.id);
    expect((await f.memberships.current(customer, "store-a"))).toMatchObject({ heldOrders: 0, usedOrders: 0 });
    expect((await f.service.quote(cart(), customer)).subtotalCents).toBe(1800);
  });
  it("le aggiunte conservano il beneficio originale e pagano il delta pieno", async () => {
    const f = await setup(); const sent = await f.submit();
    expect((await f.memberships.current(customer, "store-a"))).toMatchObject({ usedOrders: 1, heldOrders: 0 });
    const lines = [{ productId: "b", quantity: 1, optionIds: [], notes: "" }];
    const quote = await f.service.additionQuote(customer, sent.order.id, lines);
    expect(quote.deltaCents).toBe(800);
    expect((await f.service.quote(cart(), customer)).subtotalCents).toBe(2000);
  });
  it("sconta nel gruppo soltanto il residuo non pagato senza richiedere coupon selezionati", async () => {
    const f = await setup(); f.payments.createStatus = "paid";
    const groups = createGroupOrderingService({ repository: f.repository, ordering: f.service, payments: f.payments, now: f.options.now });
    const host = { actor: customer, capability: "host-capability" }; const guest = { actor: otherCustomer, capability: "guest-capability" };
    let group = await groups.create(host, { storeId: "store-a", lines: cart().lines, idempotencyKey: "create-group" });
    group = await groups.join(guest, group.id, { inviteToken: group.inviteToken!, lines: [{ productId: "b", quantity: 1, optionIds: [], notes: "" }] });
    const paid = await groups.payShare(guest, group.id, { revision: group.revision, idempotencyKey: "pay-share" });
    const fulfillment = { mode: "pickup" as const, slotId: "slot", notes: "" };
    const quote = await groups.quote(host, group.id, { revision: paid.group.revision, fulfillment });
    expect(quote).toMatchObject({ prepaidCents: 800, remainingCents: 1800, quote: { subtotalCents: 2600, promotions: { membership: { discountCents: 200 } } } });
    const sent = await groups.checkout(host, group.id, { revision: quote.revision, fingerprint: quote.quote.fingerprint, fulfillment, phone: "3331234567", method: "cash", idempotencyKey: "checkout-group" });
    expect(sent.order.quote.promotions?.membership?.discountCents).toBe(200);
    expect((await f.memberships.current(customer, "store-a"))).toMatchObject({ usedOrders: 1, heldOrders: 0 });
    await f.complete(sent.order);
    await groups.refund(operator, group.id, { paymentId: paid.payment.id, idempotencyKey: "refund-guest-share" });
    expect((await f.service.orders(customer))[0]?.status).toBe("completed");
    expect((await f.memberships.current(customer, "store-a"))).toMatchObject({ usedOrders: 1, heldOrders: 0 });
  });
  it("recupera la creazione della bozza senza duplicarla e conserva il pubblicato fino alla conferma", async () => {
    const f = await setup();
    const initial = await f.memberships.savePlan(operator, "store-a", { ...offer, requestId: "draft-request" });
    const replay = await f.memberships.savePlan(operator, "store-a", { ...offer, requestId: "draft-request" });
    expect(replay.id).toBe(initial.id);
    await expect(f.memberships.savePlan(operator, "store-a", { ...offer, requestId: "draft-request", priceCents: 1600 })).rejects.toMatchObject({ code: "idempotency_conflict" });
    const published = await f.memberships.publish(operator, "store-a", initial.id, initial.revision);
    const changed = await f.memberships.savePlan(operator, "store-a", { ...offer, id: published.id, revision: published.revision, priceCents: 2000 });
    expect((await f.memberships.plans(customer, "store-a")).find(plan => plan.id === initial.id)?.priceCents).toBe(1500);
    expect((await f.memberships.plans(operator, "store-a", true)).find(plan => plan.id === initial.id)?.priceCents).toBe(2000);
    await f.memberships.publish(operator, "store-a", changed.id, changed.revision);
    expect((await f.memberships.plans(customer, "store-a")).find(plan => plan.id === initial.id)?.priceCents).toBe(2000);
  });
  it("una lettura provider tardiva non annulla una disdetta confermata nel frattempo", async () => {
    const f = await setup({ ...offer, recurring: true }); const member = await f.memberships.current(customer, "store-a"); if (!member) throw new Error("Piano assente");
    let finish: (value: MembershipProviderState) => void = () => {}; let start = () => {};
    const remote = new Promise<MembershipProviderState>(resolve => { finish = resolve; }); const started = new Promise<void>(resolve => { start = resolve; });
    f.membershipProvider.read = async () => { start(); return remote; };
    const lateRead = f.memberships.reconcile(customer, "store-a", member.id);
    await started;
    expect(await f.memberships.cancelRenewal(customer, "store-a", member.id, "cancel-late-read")).toMatchObject({ cancelAtPeriodEnd: true });
    finish({ ...f.membershipRemote, cancelAtPeriodEnd: false }); await lateRead;
    expect(await f.memberships.current(customer, "store-a")).toMatchObject({ cancelAtPeriodEnd: true });
  });
  it("una richiesta di disdetta non viene mostrata come riuscita senza conferma del provider", async () => {
    const f = await setup({ ...offer, recurring: true }); const member = await f.memberships.current(customer, "store-a"); if (!member) throw new Error("Piano assente");
    f.membershipProvider.cancel = async () => ({ ...f.membershipRemote, cancelAtPeriodEnd: false });
    expect(await f.memberships.cancelRenewal(customer, "store-a", member.id, "cancel-unconfirmed")).toMatchObject({ cancelAtPeriodEnd: false });
    expect(await f.memberships.reconcileJob(customer.id, "store-a")).toMatchObject({ status: "wait", nextAttemptAt: "2030-01-01T12:01:00.000Z" });
  });
  it("un rimborso incerto conserva il record da riconciliare anche dopo la scadenza", async () => {
    const f = await setup(); const member = await f.memberships.current(customer, "store-a"); if (!member) throw new Error("Piano assente");
    f.membershipProvider.refund = async () => ({ ...f.membershipRemote });
    expect(await f.memberships.refund(operator, "store-a", member.id, "refund-uncertain")).toMatchObject({ status: "active", refundPending: true });
    f.advance(32 * 86400000);
    await expect(f.memberships.purchase(customer, "store-a", member.plan.id, "new-after-expiry")).rejects.toMatchObject({ code: "revision_conflict" });
    expect((await f.memberships.current(customer, "store-a"))?.id).toBe(member.id);
  });
  it("un rimborso definitivamente fallito ferma i retry automatici e richiede una nuova richiesta esplicita", async () => {
    const f = await setup(); const member = await f.memberships.current(customer, "store-a"); if (!member) throw new Error("Piano assente");
    let attempts = 0;
    f.membershipProvider.refund = async () => { attempts++; return { ...f.membershipRemote, refundFailed: true }; };
    const failed = await f.memberships.refund(operator, "store-a", member.id, "refund-first");
    expect(failed).toMatchObject({ status: "active", refundFailed: true }); expect(failed.refundPending).not.toBe(true);
    await f.memberships.reconcileJob(customer.id, "store-a");
    await f.memberships.refund(operator, "store-a", member.id, "refund-first");
    expect(attempts).toBe(1);
    f.membershipProvider.refund = async () => { attempts++; return { ...f.membershipRemote, status: "refunded" }; };
    expect(await f.memberships.refund(operator, "store-a", member.id, "refund-retry")).toMatchObject({ status: "refunded" });
    expect(attempts).toBe(2);
  });
  it("riconcilia ancora un rimborso pending quando anche il provider considera il piano scaduto", async () => {
    const f = await setup(); const member = await f.memberships.current(customer, "store-a"); if (!member) throw new Error("Piano assente");
    f.membershipProvider.refund = async () => ({ ...f.membershipRemote, status: "expired" });
    expect(await f.memberships.refund(operator, "store-a", member.id, "refund-expired")).toMatchObject({ status: "expired", refundPending: true });
    expect(await f.memberships.reconcileJob(customer.id, "store-a")).toMatchObject({ status: "wait" });
  });
});
