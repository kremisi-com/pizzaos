// @vitest-environment node
import { randomUUID } from "node:crypto";
import type { IndividualStore, ProposalDesk, ProposalDraft, ProposalRecord } from "@pizzaos/domain";
import { Pool } from "pg";
import Stripe from "stripe";
import Fastify from "fastify";
import { createRestaurantBilling } from "./restaurant-onboarding/billing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { databaseSchemaSql } from "./database-schema/schema";
import { activateOrderingEntityStorage, convertOrderingStorage } from "./entity-ordering-repository";
import type { OperationalEmailMessage } from "./operational-emails";
import { createOrderingRuntimeRepository } from "./ordering-runtime-repository";
import { createOrderingService } from "./ordering-service";
import { aiWarnings, runProposalSchedule } from "./restaurant-onboarding/proposal-schedule";
import { createRestaurantOnboarding } from "./restaurant-onboarding/service";

const database =
  process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const target = new URL(database);
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
  target.pathname !== "/pizzaos_individual_test" ||
  target.search
) {
  throw new Error("Per le proposte serve il database locale pizzaos_individual_test.");
}
const operator = { id: "super", name: "Superadmin", email: "super@example.test" };
const owner = { id: "owner", name: "Mario Rossi", email: "owner@example.test" };
const details = {
  firstName: "Mario",
  lastName: "Rossi",
  restaurantName: "Pizzeria",
  address: "Via Roma 1, Roma",
  phone: "+39061234567"
};
const draft: ProposalDraft = {
  storeId: "managed",
  recipient: owner.email,
  message: "Invito privato",
  expiry: "2099-12-31",
  profile: {
    ...details,
    company: "Pizzeria Srl",
    taxCode: "",
    vat: "10000000000",
    legalAddress: "Via Torino 2, Roma",
    billingEmail: "billing@example.test",
    pec: "",
    sdi: "ABC1234"
  },
  terms: {
    plan: "complete",
    monthly: 8800,
    tax: "IVA inclusa",
    activation: 1000,
    free: 15,
    unit: "days",
    start: "",
    discountMonths: 2,
    discounted: 3300,
    method: "wire",
    request: "manual",
    notes: ""
  }
};
const statements = {
  conditions: true,
  processing: true,
  privacyRead: true,
  authority: true,
  offer: true,
  capacity: "owner"
} as const;
const conflict = { code: "revision_conflict" };
const invalid = { code: "invalid_input" };
const adminOrigin = "https://admin.example.test";

function setup(pool: Pool) {
  const repository = createOrderingRuntimeRepository(pool, { admit: async () => ({ runId: randomUUID() }) });
  const unused = async (): Promise<never> => {
    throw new Error("Pagamento inatteso.");
  };
  const superadminEmails = [operator.email];
  const ordering = createOrderingService({
    repository,
    superadminEmails,
    payments: { create: unused, read: unused, cancel: unused, refund: unused, readRefund: unused }
  });
  const messages: OperationalEmailMessage[] = [];
  const send = vi.fn(async (message: OperationalEmailMessage) => {
    messages.push(message);
  });
  const { port } = createRestaurantOnboarding({
    pool,
    repository,
    ordering,
    superadminEmails,
    adminOrigin,
    orderingDomain: "example.test",
    proposalSecret: randomUUID(),
    stripe: new Stripe("sk_test_fixture", { host: "127.0.0.1", port: 1, protocol: "http", maxNetworkRetries: 0 }),
    email: { from: "admin@example.test", sender: { send }, allowRecipient: async (to) => to.endsWith("@example.test") }
  });
  const proposals = port.proposals!;
  const { recipient } = proposals;
  const admin = (command: unknown) => proposals.admin(operator, command);
  const read = (token: string) => recipient({ action: "read", token });
  const accept = (token: string, revision: number) => recipient({ action: "accept", token, revision, statements });
  async function save(input = draft) {
    const id = randomUUID();
    return record(await admin({ action: "save", id, revision: 0, draft: input }), id);
  }
  async function issue(saved: ProposalRecord) {
    const { id, revision } = saved;
    const issued = record(await admin({ action: "issue", id, revision }), id);
    const url = new URL(issued.url!);
    expect(url.origin + url.pathname + url.search).toBe(adminOrigin + "/proposta");
    expect(url.hash.length).toBeGreaterThan(1);
    return { token: url.hash.slice(1), issued };
  }
  async function confirm(input = draft) {
    const { token } = await issue(await save(input));
    return accept(token, (await read(token)).revision);
  }
  const verify = ({ id, revision }: { id: string; revision: number }, storeId = draft.storeId) =>
    admin({ action: "verify", id, revision, storeId, checkedRegister: true });
  return { port, proposals, admin, read, accept, recipient, save, issue, confirm, verify, send, messages };
}

function record(desk: ProposalDesk, id: string) {
  const found = desk.proposals.find((p) => p.id === id);
  if (!found) throw new Error("Proposta assente.");
  return found;
}

async function prepareStore(pool: Pool) {
  const store: IndividualStore = {
    id: draft.storeId,
    name: details.restaurantName,
    address: details.address,
    acceptingOrders: false,
    latitude: 45,
    longitude: 9,
    timeZone: "Europe/Rome",
    deliveryBands: [],
    ingredients: [],
    slots: [],
    products: [
      {
        id: "pizza",
        name: "Pizza",
        description: "",
        priceCents: 800,
        available: true,
        allergens: [],
        ingredients: {},
        options: []
      }
    ],
    menu: { id: "menu", name: "Menu", sections: [{ id: "pizze", name: "Pizze", productIds: ["pizza"] }] }
  };
  await pool.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES(1,$1)", [
    {
      stores: { [store.id]: store },
      memberships: [{ storeId: store.id, email: owner.email }],
      orders: {},
      idempotency: {},
      events: [],
      cursor: 0
    }
  ]);
  const { sourceHash } = await convertOrderingStorage(pool, { apply: false, environment: "test" });
  await convertOrderingStorage(pool, { apply: true, environment: "test", expectedSourceHash: sourceHash });
  await activateOrderingEntityStorage(pool, {
    environment: "test",
    expectedSourceHash: sourceHash,
    writersStopped: true
  });
}

function oneSuccess(results: PromiseSettledResult<unknown>[]) {
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((result) => result.status === "rejected")).toMatchObject([{ reason: conflict }]);
}

describe("Proposte private e accordi della pizzeria", { timeout: 30000 }, () => {
  let pool: Pool;
  let control: Pool;
  let schema: string;
  let api: ReturnType<typeof setup>;
  let documentText: string;
  beforeEach(async () => {
    schema = "proposals_" + randomUUID().replaceAll("-", "");
    control = new Pool({ connectionString: database });
    await control.query(`CREATE SCHEMA "${schema}"`);
    pool = new Pool({ connectionString: database, options: `-c search_path=${schema}` });
    await pool.query(await databaseSchemaSql());
    const commercial = {
      method: "trial",
      plan: "essential",
      initialPlan: "essential",
      revision: randomUUID(),
      amountCents: 4900,
      names: { essential: "Essential", grow: "Grow" },
      prices: { essential: 4900, grow: 9900 }
    };
    await pool.query(
      `INSERT INTO pizzaos_restaurant_onboarding
      (id,store_id,owner_id,owner_email,details,commercial,subscription_status,period_ends_at,billing_allowed_until,provisioned)
      VALUES ('registration',$1,$2,$3,$4,$5,'active',now()+interval '1 month',now()+interval '37 days',true)`,
      [draft.storeId, owner.id, owner.email, details, commercial]
    );
    documentText = "Originale";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (path) => {
      expect(String(path)).toMatch(/^https:\/\/admin\.example\.test\/accordi\/(trattamento|condizioni|privacy)\.html$/);
      return new Response(`<html>${path} ${documentText}</html>`, { headers: { "content-type": "text/html" } });
    });
    api = setup(pool);
  }, 30000);
  afterEach(async () => {
    vi.restoreAllMocks();
    await pool?.end();
    try {
      await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await control.end();
    }
  });

  it("richiede dichiarazioni distinte e conserva una sola ricevuta anche dopo una risposta persa", async () => {
    const { admin, proposals, issue, save, read, accept, recipient, messages } = api;
    await expect(proposals.admin(owner, { action: "read" })).rejects.toMatchObject({ code: "forbidden" });
    await expect(save({ ...draft, recipient: "indirizzo errato" })).rejects.toMatchObject(invalid);
    const saved = await save();
    expect(saved.url).toBeUndefined();
    const { token, issued } = await issue(saved);
    const first = await read(token);
    expect(first).toMatchObject({ terms: draft.terms, profile: draft.profile, edition: issued.edition });
    expect(first.benefits).toEqual(saved.benefits);
    expect(first.benefitCategories).toEqual(saved.benefitCategories);
    expect(first.benefitCategories).toHaveLength(first.benefits.length);
    expect(first.benefitCategories?.[first.benefits.indexOf("Sito personalizzato")]).toBe("Menu e sito");
    expect(first.benefits).not.toContain("Deliveroo");
    expect(first).not.toHaveProperty("storeId");
    expect(first).not.toHaveProperty("message");
    expect(first).not.toHaveProperty("nonce");
    expect(first.proof).toBeUndefined();
    expect(await read(token)).toEqual(first);
    const { id, revision } = first;
    expect(record(await admin({ action: "read" }), id).state).toBe("viewed");
    const command = { action: "accept", token, revision, statements };
    for (const key of ["privacyRead", "conditions", "processing", "authority", "offer", "capacity"]) {
      await expect(recipient({ ...command, statements: { ...statements, [key]: false } })).rejects.toMatchObject(
        invalid
      );
    }
    await expect(recipient({ ...command, terms: { monthly: 1 } })).rejects.toMatchObject(invalid);
    await expect(
      recipient({ ...command, statements: { ...statements, acceptedAt: "2001-01-01" } })
    ).rejects.toMatchObject(invalid);
    expect(messages).toHaveLength(0);
    oneSuccess(await Promise.allSettled([accept(token, revision), accept(token, revision)]));
    const accepted = await read(token);
    expect(accepted).toMatchObject({
      proof: { ...statements, acceptedAt: expect.any(String) },
      receiptDelivery: "sent",
      edition: first.edition
    });
    expect(messages.map((m) => m.to).sort()).toEqual([owner.email, operator.email].sort());
    expect(
      messages
        .find((m) => m.to === owner.email)
        ?.attachments?.map((a) => a.filename)
        .sort()
    ).toEqual(["condizioni.html", "privacy.html", "ricevuta.json", "trattamento.html"]);
    expect(messages.find((m) => m.to === owner.email)?.text).toContain(first.edition.version);
    expect(messages.find((m) => m.to === operator.email)?.text).not.toContain(token);
    await expect(accept(token, accepted.revision)).rejects.toMatchObject(conflict);
    await expect(
      recipient({ action: "patch", token, patch: { company: { expected: draft.profile.company, value: "" } } })
    ).rejects.toMatchObject(conflict);
    await expect(admin({ action: "revoke", id, revision: accepted.revision })).rejects.toMatchObject(conflict);
    expect(await read(token)).toEqual(accepted);
    expect(messages).toHaveLength(2);
  });

  it("unisce campi indipendenti, rifiuta i conflitti senza modifiche parziali e richiede l'ultima revisione", async () => {
    const { issue, save, read, accept, recipient } = api;
    const { token } = await issue(await save());
    const first = await read(token);
    const patch = (patch: unknown) => recipient({ action: "patch", token, patch });
    await Promise.all([
      patch({ company: { expected: draft.profile.company, value: "Nuova Srl" } }),
      patch({ phone: { expected: details.phone, value: "+39061234568" } })
    ]);
    const updated = await read(token);
    expect(updated.profile).toEqual({ ...draft.profile, company: "Nuova Srl", phone: "+39061234568" });
    await expect(accept(token, first.revision)).rejects.toMatchObject(conflict);
    await expect(
      patch({ company: { expected: "Nuova Srl", value: "" }, phone: { expected: details.phone, value: "" } })
    ).rejects.toMatchObject(conflict);
    await expect(patch({ company: { expected: "Nuova Srl", value: null } })).rejects.toMatchObject(invalid);
    expect(await read(token)).toEqual(updated);
    const edit = (value: string) => patch({ company: { expected: "Nuova Srl", value } });
    oneSuccess(await Promise.allSettled([edit("Prima Srl"), edit("Seconda Srl")]));
    const winner = await read(token);
    expect(["Prima Srl", "Seconda Srl"]).toContain(winner.profile.company);
    const cleared = await patch({ company: { expected: winner.profile.company, value: "" } });
    await expect(accept(token, cleared.revision)).rejects.toMatchObject(invalid);
    expect((await read(token)).proof).toBeUndefined();
  });

  it("invalida i link rigenerati, revocati e scaduti anche per scritture già preparate", async () => {
    const { admin, issue, save, read, recipient, accept, messages } = api;
    const previous = await issue(await save());
    const first = await read(previous.token);
    const current = await issue(record(await admin({ action: "read" }), first.id));
    expect(current.token).not.toEqual(previous.token);
    await expect(read(previous.token)).rejects.toMatchObject({ code: "not_found" });
    await expect(accept(previous.token, first.revision)).rejects.toMatchObject({ code: "not_found" });
    const page = await read(current.token);
    await admin({ action: "revoke", id: page.id, revision: page.revision });
    const expiring = await issue(await save());
    const expiringPage = await read(expiring.token);
    await pool.query(`UPDATE pizzaos_proposals SET payload=jsonb_set(payload,'{expiry}','"2001-01-01"') WHERE id=$1`, [
      expiringPage.id
    ]);
    for (const [token, revision] of [
      [current.token, page.revision],
      [expiring.token, expiringPage.revision]
    ] as const) {
      await expect(read(token)).rejects.toMatchObject({ code: "not_found" });
      await expect(accept(token, revision)).rejects.toMatchObject({ code: "not_found" });
      await expect(
        recipient({ action: "patch", token, patch: { company: { expected: draft.profile.company, value: "" } } })
      ).rejects.toMatchObject({ code: "not_found" });
    }
    expect(messages).toHaveLength(0);
  });

  it("blocca sia la conferma sia la verifica su un'edizione superata senza cambiare la ricevuta", async () => {
    const { port, issue, save, read, accept, verify } = api;
    const a = await issue(await save());
    const b = await issue(await save());
    const accepted = await accept(a.token, (await read(a.token)).revision);
    const pending = await read(b.token);
    documentText = "Modifica";
    await port.agreementNotice(operator, await port.agreementNotice(operator));
    await expect(accept(b.token, pending.revision)).rejects.toMatchObject(conflict);
    await expect(verify(accepted)).rejects.toMatchObject(conflict);
    expect(await read(a.token)).toEqual(accepted);
    const replacement = await issue(await save());
    const current = await read(replacement.token);
    expect(current.edition.version).not.toBe(accepted.edition.version);
    expect(current.proof).toBeUndefined();
  });

  it("non trasferisce la prova a una seconda sede o a un nuovo titolare con la stessa email", async () => {
    const { confirm, verify, admin } = api;
    const collaborator = await confirm({ ...draft, storeId: "", recipient: "collaborator@example.test" });
    await expect(verify(collaborator)).rejects.toMatchObject(conflict);
    const accepted = await confirm();
    await pool.query(
      `INSERT INTO pizzaos_restaurant_onboarding(id,store_id,owner_id,owner_email,details,commercial,provisioned)
      SELECT 'other','other',owner_id,owner_email,details,commercial,true FROM pizzaos_restaurant_onboarding WHERE store_id=$1`,
      [draft.storeId]
    );
    await expect(verify(accepted, "other")).rejects.toMatchObject(conflict);
    await pool.query("UPDATE pizzaos_restaurant_onboarding SET owner_id='new-owner' WHERE store_id=$1", [
      draft.storeId
    ]);
    await expect(verify(accepted)).rejects.toMatchObject(conflict);
    expect(record(await admin({ action: "read" }), accepted.id).verified).toBeUndefined();
    expect((await pool.query("SELECT * FROM pizzaos_agreement_receipts")).rowCount).toBe(0);
  });

  it("richiede la decorrenza prima di emettere per una sede pubblicata e preserva il canone attivo", async () => {
    const { issue, save, confirm, verify } = api;
    const current = async () => (await pool.query("SELECT * FROM pizzaos_restaurant_onboarding")).rows;
    await pool.query(`UPDATE pizzaos_restaurant_onboarding SET paid_initial=true, published_at=now(), customer_id='cus_test',
      subscription_id='sub_test', renews=true, commercial=jsonb_set(commercial,'{method}','"stripe"')`);
    const before = await current();
    await expect(issue(await save())).rejects.toMatchObject(invalid);
    const accepted = await confirm({ ...draft, terms: { ...draft.terms, start: "2098-01-01" } });
    expect(record(await verify(accepted), accepted.id).verified?.storeId).toBe(draft.storeId);
    expect(await current()).toEqual(before);
  });

  it("riserva una sola sede al destinatario di una proposta senza sede e attende la verifica", async () => {
    await prepareStore(pool);
    const { port, issue, save, accept, read, verify, admin } = api;
    const applicant = { ...owner, id: "applicant", email: "applicant@example.test" };
    const { token } = await issue(
      await save({
        ...draft,
        recipient: applicant.email,
        storeId: "",
        profile: { ...draft.profile, address: "Via Milano 2, Roma" }
      })
    );
    const page = await read(token);
    const claim = () => port.claimProposal!(applicant, page.id);
    await expect(claim()).rejects.toMatchObject(conflict);
    await accept(token, page.revision);
    expect((await port.registration(owner)).privateProposals ?? []).toHaveLength(0);
    await expect(port.claimProposal!(owner, page.id)).rejects.toMatchObject(conflict);
    expect((await port.registration(applicant)).privateProposals).toEqual([
      { id: page.id, name: details.restaurantName, plan: page.planName }
    ]);
    const [first, second] = await Promise.all([claim(), claim()]);
    expect(second).toEqual(first);
    expect(await claim()).toEqual(first);
    expect(first).toMatchObject({
      registration: { email: applicant.email, stage: "preparation" },
      plan: { name: page.planName, amountCents: draft.terms.monthly }
    });
    const storeId = first.registration!.storeId!;
    expect(storeId).toBeTruthy();
    expect((await port.registration(applicant)).privateProposals ?? []).toHaveLength(0);
    await expect(port.claimProposal!({ ...applicant, id: "someone-else" }, page.id)).rejects.toMatchObject(conflict);
    const waiting = await port.store(operator, storeId);
    expect(waiting).toMatchObject({
      canPublish: false,
      periodEndsAt: null,
      invoices: [],
      agreements: { receipt: null }
    });
    await expect(
      port.commercial(operator, storeId, { action: "wire", revision: waiting.commercial!.revision, cents: 4300 })
    ).rejects.toMatchObject(conflict);
    const bound = record(await admin({ action: "read" }), page.id);
    expect(bound.storeId).toBe(storeId);
    await verify(bound, storeId);
    expect(await port.store(operator, storeId)).toMatchObject({
      periodEndsAt: null,
      agreements: { receipt: { id: page.id } },
      commercial: { proposal: { id: page.id, pendingPublication: true, dueCents: 4300 } }
    });
  });

  it("non ripete un invio se manca la risposta del trasporto", async () => {
    const { issue, save, send, admin } = api;
    const { issued } = await issue(await save());
    const email = (revision: number) => admin({ action: "email", id: issued.id, revision });
    send.mockRejectedValueOnce(new Error("Esito non disponibile"));
    const uncertain = record(await email(issued.revision), issued.id);
    expect(uncertain.delivery).toBe("uncertain");
    await expect(email(uncertain.revision)).rejects.toMatchObject(conflict);
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        to: draft.recipient,
        text: expect.stringContaining(issued.url!)
      })
    );
  });

  it("rivalida la decorrenza quando la sede viene pubblicata prima della firma", async () => {
    const { token } = await api.issue(await api.save());
    const pending = await api.read(token);
    await pool.query("UPDATE pizzaos_restaurant_onboarding SET published_at=clock_timestamp()");
    await expect(api.accept(token, pending.revision)).rejects.toMatchObject({ code: "not_found" });
    await expect(api.admin({ action: "email", id: pending.id, revision: pending.revision })).rejects.toMatchObject(
      conflict
    );
    expect(api.messages).toHaveLength(0);
  });

  it("ferma dati anagrafici incongruenti prima della firma e accetta la correzione", async () => {
    const wrong = { ...draft, profile: { ...draft.profile, lastName: "Verdi" } };
    const { token } = await api.issue(await api.save(wrong));
    const page = await api.read(token);
    await expect(api.accept(token, page.revision)).rejects.toMatchObject(invalid);
    expect(api.messages).toHaveLength(0);
    const fixed = await api.recipient({
      action: "patch",
      token,
      patch: { lastName: { expected: "Verdi", value: draft.profile.lastName } }
    });
    const result = await api.accept(token, fixed.revision);
    expect(record(await api.verify(result), page.id).verified?.storeId).toBe(draft.storeId);
  });

  it("blocca destinatari incoerenti e bozze che hanno perso il titolare", async () => {
    await expect(api.save({ ...draft, recipient: "another@example.test" })).rejects.toMatchObject(invalid);
    const saved = await api.save();
    await pool.query("UPDATE pizzaos_restaurant_onboarding SET owner_id='changed'");
    await expect(api.issue(saved)).rejects.toMatchObject(conflict);
  });

  it.each([0, 5])("non pubblica prima della decorrenza futura con %i giorni gratuiti", async (free) => {
    await prepareStore(pool);
    const p = await api.confirm({ ...draft, terms: { ...draft.terms, free, start: "2098-01-01" } });
    await api.verify(p);
    expect(await api.port.store(operator, draft.storeId)).toMatchObject({
      canPublish: false,
      billingStatus: "pending"
    });
    await expect(
      api.port.publish(operator, draft.storeId, "forno", { receiptId: p.id, checkedRegister: true })
    ).rejects.toMatchObject(conflict);
  });

  it.each(["acceptance", "due", "manual"] as const)("prenota un solo avviso per rata · %s", async (request) => {
    const { settings } = await api.admin({ action: "read" });
    await api.admin({
      action: "settings",
      revision: 0,
      settings: { ...settings, account: "Esempio", iban: "IT60X0542811101000000123456" }
    });
    const p = await api.confirm({ ...draft, terms: { ...draft.terms, free: 0, start: "2020-01-01", request } });
    const schedule = () =>
      runProposalSchedule({
        pool,
        superadmin: () => {},
        superadminEmails: [operator.email],
        email: {
          sender: { send: api.send },
          from: "admin@example.test",
          allowRecipient: async () => true
        },
        checkout: async () => {
          throw new Error("Nessuna carta");
        }
      });
    const requests = () => api.messages.filter((m) => m.subject === "Pagamento PizzaOS");
    const verified = record(await api.verify(p), p.id);
    expect(requests()).toHaveLength(request === "acceptance" ? 1 : 0);
    if (request === "manual") {
      await schedule();
      expect(requests()).toHaveLength(0);
      await api.admin({ action: "payment", id: p.id, revision: verified.revision });
    }
    await Promise.all([schedule(), schedule()]);
    expect(requests()).toHaveLength(1);
    expect(requests()[0].text).toContain(p.id);
  });

  it("una risposta SMTP persa non blocca la rata successiva, che usa il nuovo IBAN", async () => {
    const initial = await api.admin({ action: "read" });
    const settings = { ...initial.settings, account: "Esempio", iban: "IT60X0542811101000000123456" };
    const saved = await api.admin({ action: "settings", revision: initial.settingsRevision, settings });
    const p = await api.confirm({
      ...draft,
      terms: { ...draft.terms, free: 0, start: "2020-01-01", request: "manual" }
    });
    const verified = record(await api.verify(p), p.id);
    api.send.mockRejectedValueOnce(new Error("Risposta SMTP persa"));
    const sent = record(await api.admin({ action: "payment", id: p.id, revision: verified.revision }), p.id);
    expect(sent.paymentDelivery).toBe("uncertain");
    await expect(api.admin({ action: "payment", id: p.id, revision: sent.revision })).rejects.toMatchObject(conflict);
    const revision = (await pool.query("SELECT commercial->>'revision' AS revision FROM pizzaos_restaurant_onboarding"))
      .rows[0].revision;
    await api.port.commercial(operator, draft.storeId, { action: "wire", revision, cents: 4300 });
    await pool.query("UPDATE pizzaos_restaurant_onboarding SET period_ends_at=now()-interval '1 minute'");
    const iban = "IT60X0542811101000000123457";
    await api.admin({ action: "settings", revision: saved.settingsRevision, settings: { ...settings, iban } });
    await runProposalSchedule({
      pool,
      superadmin: () => {},
      superadminEmails: [operator.email],
      email: {
        sender: { send: api.send },
        from: "admin@example.test",
        allowRecipient: async () => true
      },
      checkout: async () => {
        throw new Error("Nessuna carta");
      }
    });
    expect(api.messages.at(-1)?.text).toContain(iban);
  });

  it("rifiuta un totale iniziale non registrabile", async () => {
    const saved = await api.save({
      ...draft,
      terms: { ...draft.terms, monthly: 60000000, activation: 50000000, discountMonths: 0, discounted: 0 }
    });
    await expect(api.issue(saved)).rejects.toMatchObject(invalid);
  });

  it("trasmette canone, sconto e attivazione una sola volta allo Stripe locale senza attribuire incassi", async () => {
    const fake = Fastify();
    const bodies: URLSearchParams[] = [];
    fake.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_request, body, done) =>
      done(null, String(body))
    );
    fake.post("/v1/customers", async () => ({ id: "cus_proposal" }));
    fake.get("/v1/checkout/sessions", async () => ({
      data: bodies.length === 2 ? [{ id: "cs_quote", status: "open", url: "https://checkout.stripe.com/fixture" }] : []
    }));
    fake.post<{ Body: string }>("/v1/coupons", async (req) => {
      bodies.push(new URLSearchParams(req.body));
      return { id: "coupon" };
    });
    fake.post<{ Body: string }>("/v1/checkout/sessions", async (req) => {
      bodies.push(new URLSearchParams(req.body));
      return { id: "cs_quote", url: "https://checkout.stripe.com/fixture" };
    });
    const base = new URL(await fake.listen({ host: "127.0.0.1", port: 0 }));
    try {
      const stripe = new Stripe("sk_test_fixture", {
        host: base.hostname,
        port: Number(base.port),
        protocol: "http",
        maxNetworkRetries: 0
      });
      const billing = createRestaurantBilling(pool, stripe, {
        adminOrigin,
        priceId: "price_fixture",
        connectClientId: "ca_fixture",
        connectWebhookSecret: "whsec_fixture"
      });
      const p = await api.confirm({
        ...draft,
        terms: { ...draft.terms, method: "stripe", start: "2020-01-01", free: 0 }
      });
      await api.verify(p);
      const {
        rows: [r]
      } = await pool.query("SELECT * FROM pizzaos_restaurant_onboarding");
      const checkout = () => billing.checkout(owner.id, r.id, r.commercial.revision);
      expect(await checkout()).toEqual(await checkout());
      expect(bodies).toHaveLength(2);
      expect(Object.fromEntries(bodies[0])).toMatchObject({
        amount_off: "5500",
        duration_in_months: "2",
        currency: "eur"
      });
      expect(Object.fromEntries(bodies[1])).toMatchObject({
        "line_items[0][price_data][unit_amount]": "8800",
        "line_items[1][price_data][unit_amount]": "1000",
        "discounts[0][coupon]": "coupon"
      });
      expect((await pool.query("SELECT paid_initial FROM pizzaos_restaurant_onboarding")).rows[0].paid_initial).toBe(
        false
      );
      await expect(
        api.port.commercial(operator, draft.storeId, { action: "wire", revision: r.commercial.revision, cents: 4300 })
      ).rejects.toMatchObject(conflict);
    } finally {
      await fake.close();
    }
  });

  it("calcola gli avvisi AI senza imporre limiti al servizio", async () => {
    const { settings } = await api.admin({ action: "read" });
    const sample = { month: "2026-05", action: "menu", storeId: "managed", input: 1000000, output: 0, missing: 0 };
    const result = aiWarnings(
      [
        { ...sample, day: "2026-05-01" },
        { ...sample, day: "2026-05-02", input: 3000000 }
      ],
      { ...settings, sharePercent: 5, inputPerMillion: 200, costLimit: 700, spikePercent: 100 },
      10000,
      new Date("2026-05-02T10:00:00Z")
    );
    expect(result.cost).toBe(800);
    expect(result.alerts).toHaveLength(3);
  });

  it("verifica la sede, avvia la prova alla prima pubblicazione riuscita e incassa una volta per rata", async () => {
    await prepareStore(pool);
    const { port, confirm, verify, admin } = api;
    const { storeId } = draft;
    const store = () => port.store(operator, storeId);
    const publicOffer = (await port.registration(owner)).offer;
    const accepted = await confirm();
    expect((await store()).agreements?.receipt).toBeNull();
    await expect(
      admin({ action: "verify", id: accepted.id, revision: accepted.revision, storeId, checkedRegister: false })
    ).rejects.toMatchObject(invalid);
    await verify(accepted);
    const waiting = await store();
    expect(waiting).toMatchObject({
      canPublish: true,
      periodEndsAt: null,
      invoices: [],
      agreements: { receipt: { id: accepted.id, acceptedAt: accepted.proof?.acceptedAt, checkedAt: null } },
      commercial: {
        plan: "complete",
        proposal: { id: accepted.id, pendingPublication: true, method: "wire", dueCents: 4300 }
      }
    });
    const publish = (receiptId: string) =>
      port.publish(operator, storeId, "forno", { receiptId, checkedRegister: true });
    await expect(publish("wrong")).rejects.toMatchObject(conflict);
    expect(await store()).toMatchObject({ publishedAt: null, periodEndsAt: null, commercial: waiting.commercial });
    const opened = await publish(accepted.id);
    expect(opened).toMatchObject({
      publication: { status: "published" },
      agreements: { receipt: { checkedAt: expect.any(String) } },
      commercial: { proposal: { pendingPublication: false } },
      billingStatus: "active"
    });
    expect(Math.abs(Date.parse(opened.periodEndsAt!) - Date.parse(opened.publishedAt!) - 15 * 86400000)).toBeLessThan(
      60000
    );
    expect((await publish(accepted.id)).periodEndsAt).toBe(opened.periodEndsAt);
    expect((await port.registration(owner)).offer).toEqual(publicOffer);
    const wire = (revision: string, cents: number) =>
      port.commercial(operator, storeId, { action: "wire", revision, cents });
    await expect(wire(opened.commercial!.revision, 4300)).rejects.toMatchObject(conflict);
    for (const [cents, next] of [
      [4300, 3300],
      [3300, 8800],
      [8800, 8800]
    ]) {
      await pool.query(
        `UPDATE pizzaos_restaurant_onboarding SET period_ends_at=now()-interval '1 day',
        billing_allowed_until=now()+interval '6 days' WHERE store_id=$1`,
        [storeId]
      );
      const { revision } = (await store()).commercial!;
      await expect(wire(revision, cents + 1)).rejects.toMatchObject(conflict);
      oneSuccess(await Promise.allSettled([wire(revision, cents), wire(revision, cents)]));
      expect((await store()).commercial?.proposal?.dueCents).toBe(next);
    }
    expect((await store()).invoices.map((invoice) => invoice.paidCents).sort()).toEqual([3300, 4300, 8800]);
  });
});
