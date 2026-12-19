// @vitest-environment node
// Independent acceptance tests: REQUIREMENTS.md and CONTRACT_DESIGN.md only.
import { describe, expect, it, vi } from "vitest";
import type { CustomerBilling, CustomerAccountProfile, CustomerProfileMutation, IndividualActor } from "@pizzaos/domain";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";

const alice: IndividualActor = { id: "alice", name: "Alice", email: "alice@example.test" };
const bob: IndividualActor = { id: "bob", name: "Bob", email: "bob@example.test" };
const admin: IndividualActor = { id: "operator", name: "Operatore", email: "operator@example.test" };
const initial: CustomerAccountProfile = { name: "Alice", email: alice.email, phone: "3331111111", birthDate: null, birthdayForPizzaOS: false, birthdayStores: [], billing: null };
const billing: CustomerBilling = { kind: "private", name: "Alice Rossi", taxCode: "RSSLCU80A01H501A", vatNumber: "", address: "Via Roma 1", postalCode: "00100", city: "Roma", province: "RM", recipientCode: "", pec: "" };
function fixture() {
  const repository = createMemoryCustomerProfiles({ alice: structuredClone(initial) });
  const authorizeCorrection = vi.fn(async (actor: IndividualActor, storeId: string, customerId: string) => {
    if (actor.id !== admin.id || storeId !== "store-a" || customerId !== alice.id) throw Object.assign(new Error("Non autorizzato"), { code: "forbidden" });
  });
  const service = createCustomerProfileService({ repository, authorizeCorrection, now: () => new Date("2026-12-04T12:00:00Z") });
  return { repository, service, authorizeCorrection };
}

describe("profilo completo: contratto indipendente", () => {
  it("nega lettura e scrittura ospite e mantiene separati gli account", async () => {
    const { service } = fixture();
    await expect(service.get(null)).rejects.toMatchObject({ code: "unauthorized" });
    await expect(service.save(null, { name: { expected: "Alice", value: "Altro" } })).rejects.toMatchObject({ code: "unauthorized" });
    await service.save(alice, { name: { expected: "Alice", value: "Alice aggiornata" } });
    const other = await service.get(bob);
    expect(other).toMatchObject({ name: "Bob", email: bob.email, birthDate: null, billing: null });
    expect(other.birthdayForPizzaOS ?? false).toBe(false);
    expect(other.birthdayStores ?? []).toEqual([]);
    expect(await service.get(alice)).toMatchObject({ name: "Alice aggiornata", phone: initial.phone });
  });

  it("conserva due scritture concorrenti di campi indipendenti", async () => {
    const { service } = fixture();
    await Promise.all([
      service.save(alice, { name: { expected: "Alice", value: "Alice aggiornata" } }),
      service.save(alice, { phone: { expected: initial.phone, value: "3332222222" } })
    ]);
    expect(await service.get(alice)).toEqual({ ...initial, name: "Alice aggiornata", phone: "3332222222" });
  });

  it("serializza due scritture dello stesso campo senza accettare expected obsoleto", async () => {
    const { service } = fixture();
    const outcomes = await Promise.allSettled([
      service.save(alice, { name: { expected: "Alice", value: "Prima" } }),
      service.save(alice, { name: { expected: "Alice", value: "Seconda" } })
    ]);
    expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const failed = outcomes.find(result => result.status === "rejected");
    expect(failed?.status === "rejected" ? failed.reason : null).toMatchObject({ code: "revision_conflict" });
    expect(["Prima", "Seconda"]).toContain((await service.get(alice)).name);
  });

  it("riconosce la ripetizione dopo risposta persa senza perdere aggiornamenti indipendenti", async () => {
    const { service } = fixture();
    const command = { name: { expected: "Alice", value: "Alice aggiornata" } };
    await service.save(alice, command);
    await service.save(alice, { phone: { expected: initial.phone, value: "3332222222" } });
    expect(await service.save(alice, command)).toMatchObject({ name: "Alice aggiornata", phone: "3332222222" });
  });

  it("richiede un consenso, accetta il 29 febbraio e lascia modificare il giorno senza riscrivere i consensi", async () => {
    const { service } = fixture();
    const birthDate = { expected: null, value: "29/02" };
    await expect(service.save(alice, { birthDate })).rejects.toMatchObject({ code: "invalid_input" });
    const command = { birthDate, birthdayForPizzaOS: { expected: false, value: true } };
    await service.save(alice, command);
    expect(await service.save(alice, command)).toEqual({ ...initial, birthDate: "29/02", birthdayForPizzaOS: true });
    expect(await service.save(alice, { birthDate: { expected: "29/02", value: "31/12" } })).toEqual({ ...initial, birthDate: "31/12", birthdayForPizzaOS: true });
  });

  it("conserva il giorno fino all'ultima revoca ed elimina tutti i consensi quando il cliente elimina la data", async () => {
    const { service } = fixture();
    const command = { birthDate: { expected: null, value: "29/02" }, birthdayForPizzaOS: { expected: false, value: true }, birthdayStores: { expected: [], value: ["store-a"] } };
    await service.save(alice, command);
    expect(await service.save(alice, { birthdayForPizzaOS: { expected: true, value: false } })).toEqual({ ...initial, birthDate: "29/02", birthdayStores: ["store-a"] });
    expect(await service.save(alice, { birthdayStores: { expected: ["store-a"], value: [] } })).toEqual(initial);
    await service.save(alice, command);
    const clear = { birthDate: { expected: "29/02", value: null }, birthdayForPizzaOS: { expected: true, value: false } };
    await expect(service.save(alice, clear)).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await service.save(alice, { ...clear, birthdayStores: { expected: ["store-a"], value: [] } })).toEqual(initial);
  });

  it("rifiuta il consenso obsoleto senza cancellare il nuovo consenso o cambiare il giorno", async () => {
    const { service } = fixture();
    await service.save(alice, { birthDate: { expected: null, value: "29/02" }, birthdayStores: { expected: [], value: ["store-a"] } });
    await service.save(alice, { birthdayStores: { expected: ["store-a"], value: ["store-b"] } });
    await expect(service.save(alice, { birthDate: { expected: "29/02", value: "28/02" }, birthdayStores: { expected: ["store-a"], value: [] } })).rejects.toMatchObject({ code: "revision_conflict" });
    expect(await service.get(alice)).toEqual({ ...initial, birthDate: "29/02", birthdayStores: ["store-b"] });
  });

  it("rifiuta anni, date impossibili e formati incompleti senza salvare altri campi nello stesso comando", async () => {
    const { service } = fixture();
    for (const date of ["1990-02-28", "28/02/1990", "31/04", "30/02", "01/13", "00/12", "1/2"]) {
      await expect(service.save(alice, { name: { expected: "Alice", value: "Non salvare" }, birthDate: { expected: null, value: date }, birthdayForPizzaOS: { expected: false, value: true } })).rejects.toMatchObject({ code: "invalid_input" });
      expect(await service.get(alice)).toEqual(initial);
    }
  });

  it("nega alla sede collegata l'inserimento e la correzione senza il proprio consenso", async () => {
    const { service } = fixture();
    await expect(service.correctBirthDate(admin, "store-a", alice.id, { expected: null, value: "01/03" })).rejects.toMatchObject({ code: "forbidden" });
    await service.save(alice, { birthDate: { expected: null, value: "28/02" }, birthdayForPizzaOS: { expected: false, value: true }, birthdayStores: { expected: [], value: ["store-b"] } });
    await expect(service.correctBirthDate(admin, "store-a", alice.id, { expected: "28/02", value: "01/03" })).rejects.toMatchObject({ code: "forbidden" });
    expect((await service.get(alice)).birthDate).toBe("28/02");
  });

  it("autorizza la correzione assistita soltanto alla sede collegata e conserva gli altri dati", async () => {
    const { service, authorizeCorrection } = fixture();
    await service.save(alice, { birthDate: { expected: null, value: "28/02" }, birthdayStores: { expected: [], value: ["store-a"] } });
    await expect(service.correctBirthDate(admin, "store-b", alice.id, { expected: "28/02", value: "01/03" })).rejects.toMatchObject({ code: "forbidden" });
    await service.correctBirthDate(admin, "store-a", alice.id, { expected: "28/02", value: "01/03" });
    expect(authorizeCorrection).toHaveBeenCalledWith(admin, "store-a", alice.id);
    expect(await service.get(alice)).toEqual({ ...initial, birthdayStores: ["store-a"], birthDate: "01/03" });
    await expect(service.correctBirthDate(admin, "store-a", alice.id, { expected: "28/02", value: "01/04" })).rejects.toMatchObject({ code: "revision_conflict" });
  });

  it("salva e rimuove la rubrica fiscale senza false differenze dovute all'ordine delle chiavi", async () => {
    const { service } = fixture();
    await service.save(alice, { billing: { expected: null, value: billing } });
    const reordered = Object.fromEntries(Object.entries(billing).reverse()) as unknown as CustomerBilling;
    const updated = { ...billing, address: "Via Roma 2" };
    expect(await service.save(alice, { billing: { expected: reordered, value: updated } })).toMatchObject({ billing: updated });
    expect(await service.save(alice, { billing: { expected: updated, value: null } })).toMatchObject({ billing: null });
  });

  it("rifiuta payload aggiuntivi e dati fiscali incompleti con rollback atomico", async () => {
    const { service } = fixture();
    const forged = { name: { expected: "Alice", value: "Altro" }, customerId: bob.id } as unknown as CustomerProfileMutation;
    await expect(service.save(alice, forged)).rejects.toMatchObject({ code: "invalid_input" });
    await expect(service.save(alice, { name: { expected: "Alice", value: "Non salvare" }, billing: { expected: null, value: { ...billing, postalCode: "12" } } })).rejects.toMatchObject({ code: "invalid_input" });
    expect(await service.get(alice)).toEqual(initial);
  });
});
