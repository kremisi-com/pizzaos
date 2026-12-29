// @vitest-environment node
// Independent acceptance tests based only on requirements and public contracts.
import { describe, expect, it, vi } from "vitest";
import type { IndividualActor } from "@pizzaos/domain";
import { createMemoryEngagementRepository } from "./customer-engagement";
import type { CustomerCampaignSender, CustomerDirectory } from "./customer-engagement/contract";
import { createReviewRequestService, nextReviewRequestAt } from "./customer-engagement/review-requests";
import type { ReviewOrderCompletion, ReviewRequestOptions } from "./customer-engagement/review-requests";

const admin: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
const alice: IndividualActor = { id: "alice", name: "Alice", email: "alice@example.test" };
const url = "https://g.page/r/store-a/review";
const otherUrl = "https://g.page/r/store-b/review";
function fixture() {
  let time = new Date("2027-03-26T20:00:00Z");
  const repository = createMemoryEngagementRepository();
  const outcomes: ("sent" | "rejected" | "uncertain")[] = [];
  const reconciled: ("sent" | "rejected" | "uncertain")[] = [];
  const sender = {
    available: vi.fn<CustomerCampaignSender["available"]>(async () => true),
    send: vi.fn<CustomerCampaignSender["send"]>(async () => outcomes.shift() ?? "sent"),
    reconcile: vi.fn<CustomerCampaignSender["reconcile"]>(async () => reconciled.shift() ?? "uncertain")
  };
  const directory: CustomerDirectory = {
    authorize: async (actor, storeId) => {
      if (actor.id !== admin.id || !["store-a", "store-b"].includes(storeId)) throw Object.assign(new Error("Non autorizzato"), { code: "forbidden" });
    },
    customers: async () => [alice],
    customer: vi.fn(async (id: string) => id === alice.id ? alice : null),
    store: async () => ({ timeZone: "Europe/Rome" })
  };
  const admit = vi.fn<ReviewRequestOptions["admit"]>(async () => undefined);
  const options = { repository, sender, directory, admit, now: () => time };
  const service = createReviewRequestService(options);
  const order = (overrides: Partial<ReviewOrderCompletion> = {}): ReviewOrderCompletion => ({ orderId: "order-1", storeId: "store-a", customerId: alice.id, customerName: "Alice", storeName: "Sede A", timeZone: "Europe/Rome", completedAt: time.toISOString(), ...overrides });
  const consent = (email: boolean, push = false, storeId = "store-a", customerId = alice.id) => repository.transact("preferences", JSON.stringify([storeId, customerId]), { storeId, customerId, version: 1, preferences: { email, push } }, row => { row.preferences = { email, push }; });
  const enable = (storeId = "store-a") => service.saveConfiguration(admin, storeId, { enabled: { expected: false, value: true }, googleReviewUrl: { expected: null, value: url } });
  const request = () => {
    const admitted = admit.mock.calls.at(-1);
    if (!admitted) throw new Error("Nessuna richiesta ammessa");
    return { storeId: admitted[0], id: admitted[1], at: admitted[2] };
  };
  return { service, repository, options, sender, directory, outcomes, reconciled, admit, order, consent, enable, request, setTime: (value: string) => { time = new Date(value); } };
}

describe("richieste recensione: contratto indipendente", () => {
  it.each([
    ["2027-03-27T23:30:00Z", "2027-03-29T08:00:00.000Z"],
    ["2027-03-27T20:00:00Z", "2027-03-28T08:00:00.000Z"],
    ["2027-10-30T20:00:00Z", "2027-10-31T09:00:00.000Z"],
    ["2027-03-26T23:00:00Z", "2027-03-28T08:00:00.000Z"],
    ["2027-03-26T08:00:00Z", "2027-03-27T09:00:00.000Z"]
  ])("calcola le prossime 10 del giorno successivo da %s", (completedAt, expected) => {
    expect(new Date(nextReviewRequestAt(completedAt, "Europe/Rome")).toISOString()).toBe(expected);
  });

  it("parte disattivata, autorizza letture/scritture e isola le sedi", async () => {
    const f = fixture();
    expect(await f.service.configuration(admin, "store-a")).toEqual({ enabled: false, googleReviewUrl: null });
    await expect(f.service.configuration(null, "store-a")).rejects.toMatchObject({ code: "unauthorized" });
    await expect(f.service.configuration(alice, "store-a")).rejects.toMatchObject({ code: "forbidden" });
    await expect(f.service.saveConfiguration(alice, "store-a", {})).rejects.toMatchObject({ code: "forbidden" });
    await f.enable();
    expect(await f.service.configuration(admin, "store-b")).toEqual({ enabled: false, googleReviewUrl: null });
  });

  it.each(["http://example.test/review", "https://user:password@example.test/review", "javascript:alert(1)"])("rifiuta URL %s senza salvataggi parziali", async invalidUrl => {
    const f = fixture();
    await expect(f.service.saveConfiguration(admin, "store-a", { enabled: { expected: false, value: true }, googleReviewUrl: { expected: null, value: invalidUrl } })).rejects.toMatchObject({ code: "invalid_input" });
    expect(await f.service.configuration(admin, "store-a")).toEqual({ enabled: false, googleReviewUrl: null });
  });

  it("richiede il link per attivare e può svuotarlo solo disattivando atomicamente", async () => {
    const f = fixture();
    await expect(f.service.saveConfiguration(admin, "store-a", { enabled: { expected: false, value: true } })).rejects.toMatchObject({ code: "invalid_input" });
    await f.enable();
    await expect(f.service.saveConfiguration(admin, "store-a", { googleReviewUrl: { expected: url, value: null } })).rejects.toMatchObject({ code: "invalid_input" });
    expect(await f.service.saveConfiguration(admin, "store-a", { enabled: { expected: true, value: false }, googleReviewUrl: { expected: url, value: null } })).toEqual({ enabled: false, googleReviewUrl: null });
  });

  it("conserva campi indipendenti e rifiuta l'intero comando conflittuale", async () => {
    const f = fixture();
    await f.service.saveConfiguration(admin, "store-a", { googleReviewUrl: { expected: null, value: url } });
    await Promise.all([
      f.service.saveConfiguration(admin, "store-a", { enabled: { expected: false, value: true } }),
      f.service.saveConfiguration(admin, "store-a", { googleReviewUrl: { expected: url, value: otherUrl } })
    ]);
    expect(await f.service.configuration(admin, "store-a")).toEqual({ enabled: true, googleReviewUrl: otherUrl });
    await expect(f.service.saveConfiguration(admin, "store-a", { enabled: { expected: true, value: false }, googleReviewUrl: { expected: url, value: null } })).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await f.service.configuration(admin, "store-a")).toEqual({ enabled: true, googleReviewUrl: otherUrl });
    const results = await Promise.allSettled([url, "https://example.test/review"].map(value => f.service.saveConfiguration(admin, "store-a", { googleReviewUrl: { expected: otherUrl, value } })));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(result => result.status === "rejected")).toEqual([expect.objectContaining({ reason: expect.objectContaining({ code: "revision_conflict" }) })]);
  });

  it.each([[false, false], [false, true]])("senza consenso email non programma (email=%s push=%s)", async (email, push) => {
    const f = fixture(); await f.enable(); await f.consent(email, push);
    expect(await f.service.completed(f.order())).toBe(false);
    expect(f.admit).not.toHaveBeenCalled();
  });

  it("non recupera ordini completati quando viene attivata", async () => {
    const f = fixture(); await f.consent(true);
    expect(await f.service.completed(f.order())).toBe(false);
    await f.enable();
    expect(f.admit).not.toHaveBeenCalled();
  });

  it("completamenti concorrenti generano una sola pendente; riavvio e dispatch duplicati non reinviano", async () => {
    const f = fixture(); await f.enable(); await f.consent(true);
    const results = await Promise.all([f.service.completed(f.order()), f.service.completed(f.order({ orderId: "order-2" }))]);
    expect(results.sort()).toEqual([false, true]); expect(f.admit).toHaveBeenCalledTimes(1);
    const request = f.request();
    expect(new Date(request.at).toISOString()).toBe("2027-03-27T09:00:00.000Z");
    expect(await f.service.dispatch(request.storeId, request.id)).toBe(request.at);
    expect(f.sender.send).not.toHaveBeenCalled();
    f.setTime(request.at);
    const restarted = createReviewRequestService(f.options);
    await Promise.all([restarted.dispatch(request.storeId, request.id), f.service.dispatch(request.storeId, request.id)]);
    await restarted.dispatch(request.storeId, request.id);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
  });

  it("disattivazione e nuovo link non modificano la pendente o il suo testo congelato", async () => {
    const f = fixture(); await f.enable(); await f.consent(true);
    await f.service.completed(f.order()); const request = f.request();
    await f.service.saveConfiguration(admin, "store-a", { enabled: { expected: true, value: false }, googleReviewUrl: { expected: url, value: otherUrl } });
    f.setTime(request.at); await f.service.dispatch(request.storeId, request.id);
    expect(f.sender.send).toHaveBeenCalledWith(expect.objectContaining({ channel: "email", title: "Com’è stata la tua esperienza con Sede A?", body: `Ciao Alice, grazie per aver scelto Sede A! Com’è stata la tua esperienza? Se ti va, raccontala con una recensione su Google: ${url}. Grazie per il tuo tempo! Il team di Sede A.` }));
  });

  it("usa il testo esatto senza nome e non invia senza identità corrente", async () => {
    const f = fixture(); await f.enable(); await f.consent(true);
    await f.service.completed(f.order({ customerName: "" })); const request = f.request();
    f.setTime(request.at); await f.service.dispatch(request.storeId, request.id);
    expect(f.sender.send.mock.calls[0]?.[0].body).toBe(`Ciao! grazie per aver scelto Sede A! Com’è stata la tua esperienza? Se ti va, raccontala con una recensione su Google: ${url}. Grazie per il tuo tempo! Il team di Sede A.`);
    const missing = fixture(); await missing.enable(); await missing.consent(true, false, "store-a", "missing");
    await missing.service.completed(missing.order({ customerId: "missing" }));
    if (missing.admit.mock.calls.length) { const pending = missing.request(); missing.setTime(pending.at); await missing.service.dispatch(pending.storeId, pending.id); }
    expect(missing.sender.send).not.toHaveBeenCalled();
  });

  it("revoca prima del claim impedisce invio anche con push ancora attiva", async () => {
    const f = fixture(); await f.enable(); await f.consent(true, true);
    await f.service.completed(f.order()); const request = f.request();
    await f.consent(false, true); f.setTime(request.at);
    await f.service.dispatch(request.storeId, request.id); expect(f.sender.send).not.toHaveBeenCalled();
  });

  it("ripristino dopo le 10 rinvia alla mattina successiva senza invio tardivo", async () => {
    const f = fixture(); await f.enable(); await f.consent(true); await f.service.completed(f.order());
    const request = f.request(); f.setTime("2027-03-27T09:01:00Z");
    expect(new Date((await f.service.dispatch(request.storeId, request.id))!).toISOString()).toBe("2027-03-28T08:00:00.000Z");
    expect(f.sender.send).not.toHaveBeenCalled();
  });

  it.each(["rejected", "unavailable"] as const)("%s rinvia alle prossime 10 e usa una nuova chiave tentativo", async failure => {
    const f = fixture(); await f.enable(); await f.consent(true); await f.service.completed(f.order()); const request = f.request();
    if (failure === "rejected") f.outcomes.push("rejected"); else f.sender.available.mockResolvedValueOnce(false);
    f.setTime(request.at);
    const next = await f.service.dispatch(request.storeId, request.id);
    expect(new Date(next!).toISOString()).toBe("2027-03-28T08:00:00.000Z");
    f.setTime(next!); await f.service.dispatch(request.storeId, request.id);
    expect(f.sender.send.mock.calls.every(([input]) => input.channel === "email")).toBe(true);
    const keys = f.sender.send.mock.calls.map(([input]) => input.key); expect(new Set(keys).size).toBe(keys.length);
    expect(f.sender.send).toHaveBeenCalledTimes(failure === "rejected" ? 2 : 1);
  });

  it("incerto resta unico, riconcilia prima di riprovare e un sent riconciliato consuma cooldown", async () => {
    const f = fixture(); await f.enable(); await f.consent(true, true); await f.service.completed(f.order()); const request = f.request();
    f.outcomes.push("uncertain"); f.reconciled.push("uncertain", "sent"); f.setTime(request.at);
    await f.service.dispatch(request.storeId, request.id);
    expect(await f.service.completed(f.order({ orderId: "second" }))).toBe(false);
    await f.service.dispatch(request.storeId, request.id); await f.service.dispatch(request.storeId, request.id);
    expect(f.sender.send).toHaveBeenCalledTimes(1); expect(f.sender.reconcile).toHaveBeenCalledWith(f.sender.send.mock.calls[0]?.[0].key);
    expect(await f.service.completed(f.order({ orderId: "third" }))).toBe(false);
  });

  it("rifiuto riconciliato consente solo un nuovo tentativo la mattina successiva", async () => {
    const f = fixture(); await f.enable(); await f.consent(true); await f.service.completed(f.order()); const request = f.request();
    f.outcomes.push("uncertain"); f.reconciled.push("rejected"); f.setTime(request.at);
    await f.service.dispatch(request.storeId, request.id);
    const next = await f.service.dispatch(request.storeId, request.id);
    expect(new Date(next!).toISOString()).toBe("2027-03-28T08:00:00.000Z"); expect(f.sender.send).toHaveBeenCalledTimes(1);
    f.setTime(next!); await f.service.dispatch(request.storeId, request.id);
    expect(f.sender.send).toHaveBeenCalledTimes(2);
    expect(f.sender.send.mock.calls[1]?.[0].key).not.toBe(f.sender.send.mock.calls[0]?.[0].key);
  });

  it("risposta provider persa resta incerta anche dopo riavvio e non duplica il messaggio", async () => {
    const f = fixture(); await f.enable(); await f.consent(true); await f.service.completed(f.order()); const request = f.request();
    f.sender.send.mockRejectedValueOnce(new Error("Risposta persa dopo accettazione"));
    f.setTime(request.at);
    await f.service.dispatch(request.storeId, request.id);
    f.reconciled.push("sent");
    const restarted = createReviewRequestService(f.options);
    await restarted.dispatch(request.storeId, request.id);
    expect(f.sender.reconcile).toHaveBeenCalledWith(f.sender.send.mock.calls[0]?.[0].key);
    expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(await restarted.completed(f.order({ orderId: "after-lost-response" }))).toBe(false);
  });

  it("cooldown dura esattamente 180*24 ore dal sent e richiede un nuovo ordine", async () => {
    const f = fixture(); await f.enable(); await f.consent(true); await f.service.completed(f.order()); const request = f.request();
    f.setTime(request.at); await f.service.dispatch(request.storeId, request.id);
    const threshold = new Date(request.at).getTime() + 180 * 24 * 60 * 60 * 1000;
    f.setTime(new Date(threshold - 1).toISOString()); expect(await f.service.completed(f.order({ orderId: "early" }))).toBe(false);
    f.setTime(new Date(threshold).toISOString());
    await f.service.dispatch(request.storeId, request.id); expect(f.sender.send).toHaveBeenCalledTimes(1);
    expect(await f.service.completed(f.order({ orderId: "eligible" }))).toBe(true);
    expect(f.admit).toHaveBeenCalledTimes(2);
    await f.service.dispatch(request.storeId, request.id); expect(f.sender.send).toHaveBeenCalledTimes(1);
    await f.enable("store-b"); await f.consent(true, false, "store-b");
    expect(await f.service.completed(f.order({ orderId: "other-store", storeId: "store-b" }))).toBe(true);
    await f.consent(true, false, "store-a", "bob");
    expect(await f.service.completed(f.order({ orderId: "other-customer", customerId: "bob" }))).toBe(true);
  });
});
