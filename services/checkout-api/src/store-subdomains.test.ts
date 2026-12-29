// @vitest-environment node
import { createDefaultWeeklyOrderSchedule } from "@pizzaos/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GroupContext, GroupSnapshot, IndividualCart, IndividualCheckoutResult, IndividualOrder, IndividualQuote, IndividualStore } from "@pizzaos/domain";
import type { OrderingRepository, OrderingState } from "./ordering-contract";
import { createOrderingRuntime } from "./runtime";

const database = vi.hoisted(() => ({ repository: undefined as OrderingRepository | undefined }));
vi.mock("pg", async importOriginal => {
  const original = await importOriginal<typeof import("pg")>();
  return {
    ...original,
    Pool: class {
      on() { return this; }
      async query(sql: string, args: string[] = []) {
        if (sql.startsWith("SELECT snapshot_version")) return { rows: [] };
        if (sql.startsWith("select * from sessions")) {
          const [sessionToken] = args;
          if (![owner, operator].some(actor => actor.id === sessionToken)) return { rowCount: 0, rows: [] };
          const expires = new Date(Date.now() + 29.5 * 24 * 60 * 60 * 1000);
          return { rowCount: 1, rows: [{ sessionToken, userId: sessionToken, expires }] };
        }
        if (sql.startsWith("SELECT u.customer_registration_started")) {
          const user = [owner, operator].find(actor => actor.id === args[0]);
          return { rows: user ? [
            { started: false, action: "terms_accepted", version: "1" },
            { started: false, action: "privacy_read", version: "1" }
          ] : [] };
        }
        if (sql.startsWith("select * from users")) {
          const user = [owner, operator].find(actor => actor.id === args[0]);
          return user ? { rowCount: 1, rows: [{ ...user, adult_declared_at: new Date() }] } : { rowCount: 0, rows: [] };
        }
        throw new Error(`Unexpected query in test: ${sql}`);
      }
      async end() { /* The test owns no database connection. */ }
    }
  };
});
vi.mock("./ordering-runtime-repository", () => ({
  createOrderingRuntimeRepository: () => database.repository
}));

const owner = { id: "owner", name: "Titolare", email: "owner@example.test" };
const operator = { id: "operator", name: "Operatore", email: "operator@example.test" };
const pilotOrigin = "https://client.pizzaos.app";
const adminOrigin = "https://admin.pizzaos.app";
const siteOrigin = "https://lapizzaspeciale.pizzaos.app";
const proxySecret = "local-test-proxy-secret-at-least-32-characters";
const base = "/v1/pilot";
const roma: IndividualStore = {
  id: "roma", name: "La Pizza Speciale", latitude: 41.9, longitude: 12.5, acceptingOrders: true,
  deliveryBands: [], ingredients: [],
  orderSchedule:{...createDefaultWeeklyOrderSchedule(),services:{
    week:Array.from({length:7},()=>({kitchen:[{from:600,until:840}],pickup:[{from:660,until:840}],delivery:[]})),
    exceptions:{},ovens:[{id:"oven",size:5,cycle:5}],interval:15,deliveryLead:0,reserve:0,age:30
  }},
  products: [{ id: "margherita", name: "Margherita", description: "", priceCents: 800, available: true, allergens: [], ingredients: {}, options: [] }], slots: []
};
const napoli = { ...roma, id: "napoli", name: "Napoli" };
const pizzaLine = { productId: "margherita", quantity: 1, optionIds: [], notes: "" };
const runtimes: Awaited<ReturnType<typeof createOrderingRuntime>>[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(runtimes.splice(0).map(runtime => runtime.close()));
});

function headers(origin: string, actor?: typeof owner) {
  return { origin, "x-pizzaos-origin": origin, "x-pizzaos-proxy-secret": proxySecret,
    ...(actor && { cookie: `__Secure-authjs.session-token=${actor.id}` }) };
}

async function fixture() {
  let state: OrderingState = {
    stores: { roma, napoli }, memberships: [{ storeId: roma.id, email: operator.email }],
    orders: {}, idempotency: {}, events: [], cursor: 0
  };
  let pending = Promise.resolve();
  database.repository = {
    async read(work) {
      await pending;
      return structuredClone(await work(structuredClone(state)));
    },
    transact(work) {
      const transaction = pending.then(async () => {
        const candidate = structuredClone(state);
        const result = await work(candidate);
        state = candidate;
        return structuredClone(result);
      });
      pending = transaction.then(() => undefined, () => undefined);
      return transaction;
    }
  };
  const runtime = await createOrderingRuntime({
    DATABASE_URL: "postgres://unused:unused@127.0.0.1/pizzaos_individual_test",
    AUTH_SECRET: "local-test-auth-secret-at-least-32-characters",
    PIZZAOS_PROXY_SECRET: proxySecret,
    PIZZAOS_ALLOWED_ORIGINS: `${pilotOrigin},${adminOrigin}`,
    PIZZAOS_ORDERING_DOMAIN: "pizzaos.app",
    PIZZAOS_ORDERING_AUTH_ORIGIN: pilotOrigin,
    PIZZAOS_SUPERADMIN_EMAILS: owner.email,
    AUTH_GOOGLE_ID: "local-google-test-id",
    AUTH_GOOGLE_SECRET: "local-google-test-secret",
    SMTP_URL: "smtp://127.0.0.1:1025",
    AUTH_EMAIL_FROM: "ordini@example.test",
    STRIPE_SECRET_KEY: "sk_test_local",
    STRIPE_WEBHOOK_SECRET: "whsec_local",
    PIZZAOS_RELEASE_TARGET: "pilot", PIZZAOS_ENVIRONMENT: "test",
    LOG_LEVEL: "silent"
  });
  runtimes.push(runtime);
  const { app } = runtime;
  const save = async (store: IndividualStore & { orderingSubdomain?: string }, actor = owner) => {
    const current = await app.inject({ url: `${base}/stores/${store.id}`, headers: headers(adminOrigin, owner) });
    const configurationRevision = current.statusCode === 200 ? current.json<IndividualStore>().configurationRevision : undefined;
    return app.inject({ method: "PUT", url: `${base}/stores/${store.id}`, headers: headers(adminOrigin, actor), payload: { ...store, configurationRevision } });
  };
  return { app, save };
}

describe("sottodomini di ordinazione per sede", () => {
  it.each([pilotOrigin, "https://client.pilot.pizzaos.app"])("limita al ruolo cliente anche il SuperAdmin su %s", async origin => {
    const { app } = await fixture();
    const customer = headers(origin, owner);
    const session = await app.inject({ url: base + "/session", headers: customer });
    expect(session.json()).toMatchObject({ superadmin: false, storeIds: [] });
    const scoped = await app.inject({ url: base + "/orders?storeId=roma", headers: customer });
    expect(scoped.statusCode).toBe(404);
    const store = await app.inject({ method: "PUT", url: base + "/stores/roma", headers: customer, payload: roma });
    expect(store.statusCode).toBe(403);
    const admin = await app.inject({ url: base + "/session", headers: headers("https://admin.pilot.pizzaos.app", owner) });
    expect(admin.json()).toMatchObject({ superadmin: true });
  });
  it("espone i diritti dell'account e della sede corrente senza aprire richieste per altre sedi", async () => {
    const { app, save } = await fixture();
    expect((await save({ ...roma, orderingSubdomain: "lapizzaspeciale" })).statusCode).toBe(200);
    const url = base + "/customer-privacy";
    expect((await app.inject({ url: url + "?expectedCustomerId=1", headers: headers(siteOrigin) })).statusCode).toBe(401);
    const submit = (storeId: string | null) => app.inject({ url, method: "POST", headers: headers(siteOrigin),
      payload: { kind: "assistance", storeId, expectedCustomerId: "1", requestId: "89afe011-fbad-43e3-bf46-92469455a568" } });
    expect((await submit(null)).statusCode).toBe(401);
    expect((await submit("roma")).statusCode).toBe(401);
    expect((await submit("napoli")).statusCode).toBe(404);
  });

  it("espone i premi personali soltanto nella sede del sottodominio e dopo accesso", async () => {
    const { app, save } = await fixture();
    expect((await save({ ...roma, orderingSubdomain: "lapizzaspeciale" })).statusCode).toBe(200);
    const read = (storeId: string, actor?: typeof owner) =>
      app.inject({ url: `${base}/stores/${storeId}/offers/awards`, headers: headers(siteOrigin, actor) });
    const own = await read(roma.id, owner);
    expect(own.statusCode).toBe(200);
    expect(own.json()).toEqual([]);
    expect((await read(roma.id)).statusCode).toBe(401);
    expect((await read(napoli.id, owner)).statusCode).toBe(404);
  });

  it("assegna solo come superadmin e conserva l'indirizzo nei salvataggi senza il nuovo campo", async () => {
    const { app, save } = await fixture();
    const publication = { ...roma, orderingSubdomain: "lapizzaspeciale" };
    expect((await save(publication, operator)).statusCode).toBe(403);
    const created = await save(publication);
    expect(created.statusCode).toBe(200);
    expect(created.json()).toMatchObject({ orderingSubdomain: "lapizzaspeciale" });
    expect((await save(publication)).statusCode).toBe(200);
    expect((await save({ ...roma, name: "La Pizza Speciale aggiornata" }, operator)).statusCode).toBe(200);
    const site = await app.inject({ url: `${base}/ordering-site`, headers: headers(siteOrigin) });
    expect(site.statusCode).toBe(200);
    expect(site.json()).toEqual({ storeId: roma.id, name: "La Pizza Speciale aggiornata" });
  });

  it("riserva le etichette tecniche e rifiuta indirizzi completi, duplicati e riassegnazioni", async () => {
    const { save } = await fixture();
    for (const label of ["admin", "rider", "client", "api", "landing", "pilot", "sandbox", "www", "a.pizzaos.app", "-a", "a_1"]) {
      const invalid = await save({ ...roma, orderingSubdomain: label });
      expect(invalid.statusCode, label).toBe(400);
      expect(invalid.json()).toMatchObject({ code: "invalid_input" });
    }
    const newStore = { ...roma, id: "torino", orderingSubdomain: "lapizzaspeciale" };
    expect((await save(newStore)).statusCode).toBe(200);
    for (const store of [{ ...napoli, orderingSubdomain: "lapizzaspeciale" }, { ...newStore, orderingSubdomain: "nuovo" }]) {
      const conflict = await save(store);
      expect(conflict.statusCode).toBe(409);
      expect(conflict.json()).toMatchObject({ code: "revision_conflict" });
    }
  });

  it("assegna il nome a una sola sede quando arrivano due salvataggi concorrenti", async () => {
    const { app, save } = await fixture();
    const claimed = [roma, napoli];
    const responses = await Promise.all(claimed.map(store => save({ ...store, orderingSubdomain: "lapizzaspeciale" })));
    expect(responses.map(response => response.statusCode).sort()).toEqual([200, 409]);
    const winner = claimed[responses.findIndex(response => response.statusCode === 200)];
    const site = await app.inject({ url: `${base}/ordering-site`, headers: headers(siteOrigin) });
    expect(site.statusCode).toBe(200);
    expect(site.json()).toEqual({ storeId: winner.id, name: winner.name });
  });

  it("lega l'elenco al sito e nega catalogo, preventivo e wallet di un'altra sede", async () => {
    const { app, save } = await fixture();
    expect((await save({ ...roma, orderingSubdomain: "lapizzaspeciale" })).statusCode).toBe(200);
    const own = headers(siteOrigin);
    const stores = await app.inject({ url: `${base}/stores`, headers: own });
    expect(stores.statusCode).toBe(200);
    expect(stores.json<IndividualStore[]>().map(store => store.id)).toEqual([roma.id]);
    expect((await app.inject({ url: `${base}/stores/${roma.id}`, headers: own })).statusCode).toBe(200);
    const cart: IndividualCart = { storeId: napoli.id, mode: "pickup", slotId: null, notes: "", lines: [pizzaLine] };
    const position = { latitude: 41.901, longitude: 12.501 };
    const ownLookup = await app.inject({ method: "POST", url: `${base}/stores/${roma.id}/delivery-address-location`, headers: own, payload: position });
    expect(ownLookup.statusCode).toBe(503); // The test runtime has no Google key.
    const offsite = await Promise.all([
      app.inject({ url: `${base}/stores/${napoli.id}`, headers: own }),
      app.inject({ method: "POST", url: `${base}/quote`, headers: own, payload: { cart } }),
      app.inject({ method: "POST", url: `${base}/stores/${napoli.id}/delivery-address-location`, headers: own, payload: position }),
      app.inject({ url: `${base}/stores/${napoli.id}/loyalty`, headers: own })
    ]);
    for (const response of offsite) {
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: "not_found" });
    }
    const adminWrite = await app.inject({ method: "PUT", url: `${base}/stores/${roma.id}`,
      headers: headers(siteOrigin, owner), payload: { ...roma, name: "Aggiornamento dal sito cliente" } });
    expect([403, 404]).toContain(adminWrite.statusCode);
    expect((await app.inject({ url: `${base}/ordering-site`, headers: own })).json()).toMatchObject({ name: roma.name });
    expect((await app.inject({ url: `${base}/stores`, headers: headers(pilotOrigin) })).json<IndividualStore[]>()).toHaveLength(2);
  });

  it("distingue un indirizzo non assegnato da un'origine non autorizzata", async () => {
    const { app } = await fixture();
    const unassigned = await app.inject({ url: `${base}/ordering-site`, headers: headers(siteOrigin) });
    expect(unassigned.statusCode).toBe(404);
    expect(unassigned.json()).toMatchObject({ code: "not_found" });
    for (const denied of [headers("https://unrelated.example"), headers("https://evil.lapizzaspeciale.pizzaos.app"), { "x-pizzaos-origin": siteOrigin }]) {
      const response = await app.inject({ url: `${base}/ordering-site`, headers: denied });
      expect(response.statusCode).toBe(403);
    }
  });

  it("isola gruppi e storico e nega gli eventi ritirati sulla stessa identità su due sedi", async () => {
    const { app, save } = await fixture();
    expect((await save({ ...roma, orderingSubdomain: "lapizzaspeciale" })).statusCode).toBe(200);
    const own = headers(siteOrigin, operator);
    const pilot = headers(pilotOrigin, operator);
    const groupInput = { storeId: napoli.id, lines: [], idempotencyKey: "subdomain-group" };
    const offsiteCreation = await app.inject({ method: "POST", url: `${base}/groups`, headers: own, payload: groupInput });
    expect(offsiteCreation.statusCode).toBe(404);
    const group = await app.inject({ method: "POST", url: `${base}/groups`, headers: pilot, payload: groupInput });
    expect(group.statusCode).toBe(200);
    const groupRead = await app.inject({ url: `${base}/groups/${group.json<{ id: string }>().id}`, headers: own });
    expect(groupRead.statusCode).toBe(404);
    const cancellation = await app.inject({ method: "POST", url: `${base}/groups/${group.json<{ id: string }>().id}/cancel`, headers: pilot,
      payload: { revision: group.json<{ revision: number }>().revision, idempotencyKey: "cancel-subdomain-group" } });
    expect(cancellation.statusCode).toBe(200);

    async function place(storeId: string, requestHeaders: typeof pilot) {
      const catalog = await app.inject({ url: `${base}/stores/${storeId}`, headers: requestHeaders });
      expect(catalog.statusCode).toBe(200);
      const slotId = catalog.json<IndividualStore>().slots.find(slot => slot.capacity > 0)?.id;
      expect(slotId).toBeTruthy();
      const cart: IndividualCart = { storeId, mode: "pickup", slotId: slotId ?? null, notes: "", lines: [pizzaLine] };
      const quote = await app.inject({ method: "POST", url: `${base}/quote`, headers: requestHeaders, payload: { cart } });
      expect(quote.statusCode).toBe(200);
      const order = await app.inject({ method: "POST", url: `${base}/checkouts`, headers: requestHeaders, payload: {
        cart, fingerprint: quote.json<IndividualQuote>().fingerprint, phone: "+390612345678", method: "cash", idempotencyKey: `test-${storeId}`
      } });
      expect(order.statusCode).toBe(200);
      return order.json<IndividualCheckoutResult>().order;
    }
    const offsiteOrder = await place(napoli.id, pilot);
    const ownOrder = await place(roma.id, own);
    const history = await app.inject({ url: `${base}/orders`, headers: own });
    expect(history.statusCode).toBe(200);
    expect(history.json<IndividualOrder[]>().map(order => order.id)).toEqual([ownOrder.id]);
    const eventResponse = await app.inject({ url: `${base}/events?cursor=0`, headers: own });
    expect(eventResponse.statusCode).toBe(404);
    const foreignNotes = await app.inject({ method: "PATCH", url: `${base}/orders/${offsiteOrder.id}/notes`, headers: own, payload: { notes: "Altra sede" } });
    expect(foreignNotes.statusCode).toBe(404);
  });

  it("annulla il gruppo dal sottodominio della sede e libera il carrello dell'organizzatore", async () => {
    const { app, save } = await fixture();
    expect((await save({ ...roma, orderingSubdomain: "lapizzaspeciale" })).statusCode).toBe(200);
    const own = headers(siteOrigin, owner);
    const created = await app.inject({ method: "POST", url: `${base}/groups`, headers: own,
      payload: { storeId: roma.id, lines: [pizzaLine], idempotencyKey: "site-cancel-create" } });
    expect(created.statusCode).toBe(200);
    const group = created.json<GroupSnapshot>();
    const cancelled = await app.inject({ method: "POST", url: `${base}/groups/${group.id}/cancel`, headers: own,
      payload: { revision: group.revision, idempotencyKey: "site-cancel" } });
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json<GroupSnapshot>()).toMatchObject({ id: group.id, status: "cancelled", role: "host" });
    expect(cancelled.json<GroupSnapshot>().participants.every(person => person.lines.length === 0)).toBe(true);
    const context = await app.inject({ url: `${base}/groups/context?storeId=${roma.id}`, headers: own });
    expect(context.statusCode).toBe(200);
    expect(context.json<GroupContext>()).toEqual({ activeId: null, groups: [] });
    const read = await app.inject({ url: `${base}/groups/${group.id}`, headers: own });
    expect(read.statusCode).toBe(200);
    expect(read.json<GroupSnapshot>().status).toBe("cancelled");
  });

  it.each(["account", "ospite"])("lascia il gruppo come %s dal sottodominio senza annullare quello dell'organizzatore", async identity => {
    const { app, save } = await fixture();
    expect((await save({ ...roma, orderingSubdomain: "lapizzaspeciale" })).statusCode).toBe(200);
    const own = headers(siteOrigin, owner);
    const created = await app.inject({ method: "POST", url: `${base}/groups`, headers: own,
      payload: { storeId: roma.id, lines: [pizzaLine], idempotencyKey: "site-leave-create" } });
    expect(created.statusCode).toBe(200);
    const group = created.json<GroupSnapshot>();
    const participant = headers(siteOrigin, identity === "account" ? operator : undefined);
    const joined = await app.inject({ method: "POST", url: `${base}/groups/${group.id}/join`, headers: participant,
      payload: { inviteToken: group.inviteToken, lines: [pizzaLine], idempotencyKey: "site-leave-join" } });
    expect(joined.statusCode).toBe(200);
    const capability = joined.cookies.find(cookie => cookie.name === "pizzaos-group-access");
    expect(capability).toBeDefined();
    const access = { ...participant, cookie: [participant.cookie, `pizzaos-group-access=${capability?.value}`].filter(Boolean).join("; ") };
    const input = { revision: joined.json<GroupSnapshot>().revision, idempotencyKey: "site-leave" };
    const deniedCancel = await app.inject({ method: "POST", url: `${base}/groups/${group.id}/cancel`, headers: access, payload: input });
    expect(deniedCancel.statusCode).toBe(403);
    const deniedLeave = await app.inject({ method: "POST", url: `${base}/groups/${group.id}/leave`, headers: own, payload: input });
    expect(deniedLeave.statusCode).toBe(403);
    const left = await app.inject({ method: "POST", url: `${base}/groups/${group.id}/leave`, headers: access, payload: input });
    expect(left.statusCode).toBe(200);
    expect(left.json<GroupContext>()).toEqual({ activeId: null, groups: [] });
    const context = await app.inject({ url: `${base}/groups/context?storeId=${roma.id}`, headers: access });
    expect(context.statusCode).toBe(200);
    expect(context.json<GroupContext>()).toEqual({ activeId: null, groups: [] });
    const read = await app.inject({ url: `${base}/groups/${group.id}`, headers: own });
    expect(read.statusCode).toBe(200);
    expect(read.json<GroupSnapshot>()).toMatchObject({ status: "open", participants: [{ host: true, lines: [pizzaLine] }] });
    expect(read.json<GroupSnapshot>().participants).toHaveLength(1);
  });

  it.each(["cancel", "leave"])("nega %s dal sottodominio su un gruppo di un'altra sede", async operation => {
    const { app, save } = await fixture();
    expect((await save({ ...roma, orderingSubdomain: "lapizzaspeciale" })).statusCode).toBe(200);
    const pilot = headers(pilotOrigin, owner);
    const created = await app.inject({ method: "POST", url: `${base}/groups`, headers: pilot,
      payload: { storeId: napoli.id, lines: [pizzaLine], idempotencyKey: "offsite-transition-create" } });
    expect(created.statusCode).toBe(200);
    const group = created.json<GroupSnapshot>();
    const denied = await app.inject({ method: "POST", url: `${base}/groups/${group.id}/${operation}`, headers: headers(siteOrigin, owner),
      payload: { revision: group.revision, idempotencyKey: "offsite-transition" } });
    expect(denied.statusCode).toBe(404);
    expect(denied.json()).toMatchObject({ code: "not_found" });
    const read = await app.inject({ url: `${base}/groups/${group.id}`, headers: pilot });
    expect(read.statusCode).toBe(200);
    expect(read.json<GroupSnapshot>()).toMatchObject({ status: "open", revision: group.revision, participants: group.participants });
  });

  it("usa la callback Google stabile e restituisce il browser al sottodominio di partenza", async () => {
    const { app, save } = await fixture();
    expect((await save({ ...roma, orderingSubdomain: "lapizzaspeciale" })).statusCode).toBe(200);
    vi.stubGlobal("fetch", vi.fn(async (resource: URL | Request | string) => {
      const url = resource instanceof Request ? resource.url : String(resource);
      if (url !== "https://accounts.google.com/.well-known/openid-configuration") throw new Error(`Unexpected provider request: ${url}`);
      return Response.json({
        issuer: "https://accounts.google.com",
        authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
        token_endpoint: "https://oauth2.googleapis.com/token",
        jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
        code_challenge_methods_supported: ["S256"]
      });
    }));

    const path = "/api/pilot/auth";
    const csrf = await app.inject({ url: `${path}/csrf`, headers: headers(siteOrigin) });
    expect(csrf.statusCode).toBe(200);
    const setCookies = csrf.headers["set-cookie"];
    const cookie = (Array.isArray(setCookies) ? setCookies : [setCookies]).filter(Boolean).map(value => String(value).split(";", 1)[0]).join("; ");
    const start = (declaration: Record<string, string>) => app.inject({ method: "POST", url: `${path}/signin/google`, headers: {
      ...headers(siteOrigin), cookie, "content-type": "application/x-www-form-urlencoded"
    }, payload: new URLSearchParams({ csrfToken: csrf.json<{ csrfToken: string }>().csrfToken, callbackUrl: `${siteOrigin}/ordina`, ...declaration }).toString() });
    expect((await start({})).statusCode).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
    const signIn = await start({ adult: "1" });
    expect(signIn.statusCode).toBe(302);
    const google = new URL(String(signIn.headers.location));
    expect(google.origin).toBe("https://accounts.google.com");
    expect(google.searchParams.get("redirect_uri")).toBe(`${pilotOrigin}${path}/callback/google`);
    const state = google.searchParams.get("state");
    expect(state).toBeTruthy();
    const callbackQuery = new URLSearchParams({ state: state ?? "", code: "provider-code-test" });
    const relay = await app.inject({ url: `${path}/callback/google?${callbackQuery}`, headers: headers(pilotOrigin) });
    expect(relay.statusCode).toBe(302);
    const returnUrl = new URL(String(relay.headers.location));
    expect(returnUrl.origin).toBe(siteOrigin);
    expect(returnUrl.pathname).toBe(`${path}/callback/google`);
    expect(returnUrl.searchParams.get("state")).toBe(state);
    expect(returnUrl.searchParams.get("code")).toBe("provider-code-test");
  });
});
