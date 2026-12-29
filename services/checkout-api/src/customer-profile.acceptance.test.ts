// @vitest-environment node
// Independent acceptance tests: REQUIREMENTS.md and CONTRACT_DESIGN.md only.
import { describe, expect, it } from "vitest";
import type { CustomerBilling, CustomerAccountProfile, CustomerProfileMutation, IndividualActor } from "@pizzaos/domain";
import { createCustomerProfileService, createMemoryCustomerProfiles } from "./customer-profile";

const alice: IndividualActor = { id: "alice", name: "Alice", email: "alice@example.test" };
const bob: IndividualActor = { id: "bob", name: "Bob", email: "bob@example.test" };
const initial: CustomerAccountProfile = { name: "Alice", email: alice.email, phone: "3331111111", billing: null };
const billing: CustomerBilling = { kind: "private", name: "Alice Rossi", taxCode: "RSSLCU80A01H501A", vatNumber: "", address: "Via Roma 1", postalCode: "00100", city: "Roma", province: "RM", recipientCode: "", pec: "" };
function fixture() {
  const repository = createMemoryCustomerProfiles({ alice: structuredClone(initial) });
  return { repository, service: createCustomerProfileService({ repository }) };
}

describe("profilo completo: contratto indipendente", () => {
  it("nega lettura e scrittura ospite e mantiene separati gli account", async () => {
    const { service } = fixture();
    await expect(service.get(null)).rejects.toMatchObject({ code: "unauthorized" });
    await expect(service.save(null, { name: { expected: "Alice", value: "Altro" } })).rejects.toMatchObject({ code: "unauthorized" });
    await service.save(alice, { name: { expected: "Alice", value: "Alice aggiornata" } });
    const other = await service.get(bob);
    expect(other).toMatchObject({ name: "Bob", email: bob.email, billing: null });
    expect(other).not.toHaveProperty("birthDate");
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

  it("rifiuta data e consensi globali anche insieme a campi validi", async () => {
    const { service } = fixture();
    for (const key of ["birthDate", "birthdayForPizzaOS", "birthdayStores"]) {
      await expect(service.save(alice, { name: { expected: "Alice", value: "Non salvare" },
        [key]: { expected: null, value: "29/02" } })).rejects.toMatchObject({ code: "invalid_input" });
      expect(await service.get(alice)).toEqual(initial);
    }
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
