// @vitest-environment node
import { createOrderingService } from "../ordering-service";
import { buildOrderingApp } from "../http-app";
import { OrderingError } from "../ordering-error";
import { buildPrivateReceiver } from "../copy-runtime";
import { environmentCopy, type CopyNetwork } from "./environment-copy";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { Pool } from "pg";
import sharp from "sharp";
import { afterEach, expect, it } from "vitest";
import { migrateDatabase } from "../database-schema";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository } from "../entity-ordering-repository";
import { emptyOrderingState } from "../postgres-repository";
import type { OfferOrderingState } from "../store-promotions/state";
import { transferDemo } from "./demo-transfer";
import { commercialTransferAdapter } from "./transfer-production";
import { open, sandboxExporter, seal, type TransferChannel } from "./transfer-source";

const connectionString = process.env.PIZZAOS_TEST_DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:55438/pizzaos_individual_test";
const url = new URL(connectionString);
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.pathname !== "/pizzaos_individual_test") throw Error();
const fixtures: { pool: Pool; schema: string }[] = [];
afterEach(async () => {
  for (const { pool, schema } of fixtures.splice(0)) {
    try { await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); } finally { await pool.end(); }
  }
});

const admin = "admin@example.test";
const email = "owner@example.test";
const details = { restaurantName: "Test", address: "Via Roma 1", phone: "12345678", firstName: "A", lastName: "B" };
const options = { menu: true, photos: true, branding: true, promotions: true, delivery: false, schedule: false };
const image = () => sharp({ create: { width: 10, height: 10, channels: 3, background: "blue" } }).png().toBuffer();

async function database(source: boolean, extraImages = 0) {
  const schema = "transfer_" + randomUUID().replaceAll("-", "");
  const pool = new Pool({ connectionString, options: "-c search_path=" + schema });
  fixtures.push({ schema, pool });
  await pool.query("CREATE SCHEMA " + schema);
  await migrateDatabase(pool);
  const state: OfferOrderingState = emptyOrderingState();
  state.stores.demo = { id: "demo", name: source ? "Test" : "Production", address: details.address,
    acceptingOrders: true, latitude: 42, longitude: 13, logoImageId: "logo", contactEmail: "private",
    slots: [], ingredients: [{ id: "i", name: "Sale", stock: 7 }], deliveryBands: [],
    products: [{ id: "p", name: "Pizza", description: "", priceCents: 500, available: true, ingredients: { i: 1 },
      allergens: [], options: [], imageId: "logo" }] };
  if (source) {
    for (let index = 0; index < extraImages; index++) {
      const id = "extra-" + index;
      state.stores.demo.products.push({ ...state.stores.demo.products[0], id, imageId: id });
      await pool.query("INSERT INTO ordering_menu_images VALUES('demo',$1,'image/png',$2)", [id, await image()]);
    }
    state.memberships.push({ storeId: "demo", email }, { storeId: "demo", email: "private@example.test" });
    const published = { title: "Test", caption: "", description: "", imageId: "logo",
      imagePosition: { x: 0, y: 0 }, startsAt: null, endsAt: null, inHome: true,
      productId: "p", offer: { kind: "price" as const, value: 100 } };
    state.storeOffers = { demo: { storeId: "demo", requests: {}, homeOrder: ["old"], items: [{
      id: "old", storeId: "demo", revision: 1, createdAt: new Date().toISOString(), suspended: false,
      draft: { ...published, title: "Private draft" }, published
    }] } };
  }
  await pool.query("INSERT INTO individual_ordering_state(id,snapshot) VALUES (1,$1)", [state]);
  const { sourceHash } = await convertOrderingStorage(pool, { environment: "test", apply: false });
  await convertOrderingStorage(pool, { environment: "test", apply: true, expectedSourceHash: sourceHash });
  await activateOrderingEntityStorage(pool, { environment: "test", writersStopped: true, expectedSourceHash: sourceHash });
  const start = source ? 10 : 20;
  await pool.query(`INSERT INTO users(id,email,"emailVerified") VALUES ($1,$2,now()), ($3,$4,now()), (99,'other@example.test',now())`,
    [start, admin, start + 1, email]);
  await pool.query("INSERT INTO ordering_menu_images VALUES('demo','logo','image/png',$1)", [await image()]);
  return pool;
}

async function setup(extraImages = 0) {
  const sandbox = await database(true, extraImages);
  const production = await database(false);
  const a = generateKeyPairSync("ed25519");
  const b = generateKeyPairSync("ed25519");
  const verifiedRelease = () => "1".repeat(40);
  const source = { target: "sandbox", signingKey: a.privateKey, peerKey: b.publicKey, verifiedRelease, superadminEmails: new Set([admin]) };
  const target = { target: "production", signingKey: b.privateKey, peerKey: a.publicKey, verifiedRelease, superadminEmails: new Set([admin]) };
  const demos = new Map([["demo", { ownerId: "11", ownerEmail: email }]]);
  const exporter = sandboxExporter(sandbox, source, demos);
  const grants = new Map([["demo", { ownerId: "21", ownerEmail: email, details: { ...details } }]]);
  const wire: { send: TransferChannel } = { send: exporter };
  const adapter = commercialTransferAdapter(production, target, request => wire.send(request), grants);
  const send = (input: unknown) => transferDemo(adapter, "20", "demo", input);
  async function prepare(selection = options) {
    const view = await send({ mode: "preview", options: selection });
    if (view.status !== "preview") throw Error();
    return { mode: "apply", revision: view.revision, requestId: randomUUID(), options: selection,
      ownershipVerified: true, promotionsVerified: !!view.promotions.length };
  }
  async function unchanged() {
    for (const table of ["pizzaos_restaurant_onboarding", "pizzaos_demo_transfer_receipts"]) {
      expect((await production.query("SELECT * FROM " + table)).rowCount).toBe(0);
    }
    expect((await production.query("SELECT 1 FROM ordering_entity_records WHERE store_id <> 'demo'")).rowCount).toBe(0);
    expect((await production.query("SELECT 1 FROM ordering_menu_images WHERE store_id <> 'demo'")).rowCount).toBe(0);
    expect((await production.query("SELECT 1 FROM realtime_grants WHERE scope_kind='store' AND scope_id <> 'demo'")).rowCount).toBe(0);
  }
  return { sandbox, production, source, target, exporter, demos, grants, adapter, wire, send, prepare, unchanged };
}

it("installs a scoped, suspended store once, copies shared bytes and recovers without Sandbox", async () => {
  const { sandbox, production, target, adapter, wire, send, prepare, unchanged } = await setup();
  expect(await adapter.directory("20")).toEqual([{ environment: "sandbox", id: "demo", name: "Test", linked: false }]);
  const command = await prepare();
  await unchanged();
  const [result, again] = await Promise.all([send(command), send(command)]);
  expect(result).toEqual(again);
  if (result.status !== "created") throw Error();
  const id = result.storeId;
  expect(await adapter.directory("20")).toMatchObject([{ linked: true }]);
  const state: OfferOrderingState = await createEntityOrderingRepository(production).read!(state => state,
    { kind: "store", operation: "workspace", storeId: id });
  const store = state.stores[id];
  expect(store).toMatchObject({ name: "Test", acceptingOrders: false, pendingCopySetup: true, latitude: 0,
    ingredients: [{ stock: null }], products: [{ priceCents: 500, imageId: store.logoImageId }] });
  expect(store.logoImageId).not.toBe("logo");
  expect(JSON.stringify(store)).not.toMatch(/private|Via Roma/);
  expect(state.memberships).toEqual([{ storeId: id, email }]);
  for (const table of ["realtime_grants", "realtime_entity_grant_sources"]) {
    expect((await production.query(`SELECT DISTINCT subject_id FROM ${table} WHERE scope_kind='store' AND scope_id=$1`, [id])).rows)
      .toEqual([{ subject_id: "email:" + email }]);
  }
  expect(state.storeOffers?.[id].items[0].published?.imageId).toBe(store.logoImageId);
  expect(state.storeOffers?.[id].homeOrder).not.toEqual(["old"]);
  expect((await production.query("SELECT * FROM pizzaos_restaurant_onboarding")).rows).toMatchObject([{
    store_id: id, owner_id: "21", trial_location: "viaroma1", provisioned: true, paid_initial: false,
    commercial: null, published_at: null, period_ends_at: null
  }]);
  expect((await sandbox.query("DELETE FROM ordering_menu_images WHERE store_id='demo'")).rowCount).toBe(1);
  expect((await production.query("SELECT id,bytes FROM ordering_menu_images WHERE store_id=$1", [id])).rows)
    .toEqual([{ id: store.logoImageId, bytes: await image() }]);
  expect((await production.query("SELECT document FROM pizzaos_demo_transfer_receipts")).rows).toMatchObject([{
    document: { actorId: "20", ownerId: "21", requestId: command.requestId, promotionsVerified: true, result }
  }]);
  wire.send = async () => { throw Error("offline"); };
  target.verifiedRelease = () => "";
  expect(await send({ mode: "status", requestId: command.requestId })).toEqual(result);
  expect(await send({ ...command, requestId: command.requestId.toUpperCase() })).toEqual(result);
  await expect(send({ ...command, requestId: randomUUID() })).rejects.toMatchObject({ statusCode: 409 });
  target.superadminEmails.add("other@example.test");
  await expect(transferDemo(adapter, "99", "demo", { mode: "status", requestId: command.requestId }))
    .rejects.toMatchObject({ statusCode: 409 });
}, 30000);

it("requires both permissions, binds signatures to a fresh challenge and rejects tampered media", async () => {
  const { sandbox, production, adapter, wire, exporter, source, target, prepare, send, unchanged } = await setup();
  await expect(adapter.directory("21")).rejects.toMatchObject({ statusCode: 403 });
  const command = await prepare();
  source.superadminEmails.clear();
  await expect(adapter.directory("20")).rejects.toMatchObject({ statusCode: 403 });
  await expect(send(command)).rejects.toMatchObject({ statusCode: 403 });
  source.superadminEmails.add(admin);
  source.target = "pilot";
  await expect(send(command)).rejects.toMatchObject({ statusCode: 503 });
  source.target = "sandbox";
  source.verifiedRelease = () => "2".repeat(40);
  await expect(send(command)).rejects.toMatchObject({ statusCode: 503 });
  source.verifiedRelease = target.verifiedRelease;
  await production.query('UPDATE users SET "emailVerified"=null WHERE id=21');
  await expect(send(command)).rejects.toMatchObject({ statusCode: 403 });
  await production.query('UPDATE users SET "emailVerified"=now() WHERE id=21');
  await sandbox.query('UPDATE users SET "emailVerified"=null WHERE id=11');
  await expect(send(command)).rejects.toMatchObject({ statusCode: 403 });
  await sandbox.query('UPDATE users SET "emailVerified"=now() WHERE id=11');
  wire.send = request => exporter({ ...request, body: request.body.replace("demo", "other") });
  await expect(send(command)).rejects.toMatchObject({ statusCode: 503 });
  let replay: unknown;
  wire.send = async request => replay = await exporter(request);
  await prepare();
  wire.send = async () => replay;
  await expect(send(command)).rejects.toMatchObject({ statusCode: 503 });
  wire.send = async request => {
    const reply = await exporter(request) as { body: string; signature: string };
    return { ...reply, body: reply.body.replace('"bytes":"', '"bytes":"a') };
  };
  await expect(send(command)).rejects.toMatchObject({ statusCode: 503 });
  await unchanged();
}, 30000);

it("binds bytes to the source tenant, detects stale previews and omits deselected images", async () => {
  const { sandbox, production, prepare, send, unchanged } = await setup();
  const command = await prepare();
  await sandbox.query("UPDATE ordering_menu_images SET bytes='bad'");
  await expect(send(command)).rejects.toMatchObject({ statusCode: 409 });
  await expect(send(await prepare())).rejects.toMatchObject({ statusCode: 409 });
  await sandbox.query("UPDATE ordering_menu_images SET store_id='other'");
  await expect(prepare()).rejects.toMatchObject({ statusCode: 409 });
  await unchanged();
  const result = await send(await prepare({ ...options, photos: false, branding: false }));
  expect(result.status).toBe("created");
  expect((await production.query("SELECT * FROM ordering_menu_images WHERE store_id <> 'demo'")).rowCount).toBe(0);
}, 30000);

it("rolls back a late revocation, paused writer and a fault after the last image", async () => {
  const { production, source, wire, exporter, send, prepare, unchanged } = await setup();
  const command = await prepare();
  wire.send = async request => {
    const reply = await exporter(request);
    if (request.body.includes('"imageIds":["logo"]')) source.superadminEmails.clear();
    return reply;
  };
  await expect(send(command)).rejects.toMatchObject({ statusCode: 403 });
  await unchanged();
  wire.send = exporter;
  source.superadminEmails.add(admin);
  await production.query("UPDATE ordering_storage_control SET writes_paused=true");
  await expect(send(command)).rejects.toThrow();
  await unchanged();
  await production.query("UPDATE ordering_storage_control SET writes_paused=false");
  await production.query(`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'injected'; END; $$;
    CREATE TRIGGER refuse BEFORE INSERT ON pizzaos_demo_transfer_receipts FOR EACH ROW EXECUTE FUNCTION refuse()`);
  await expect(send(command)).rejects.toThrow("injected");
  await unchanged();
  expect(await send({ mode: "status", requestId: command.requestId })).toEqual({ status: "absent" });
  await production.query("DROP TRIGGER refuse ON pizzaos_demo_transfer_receipts");
  const results = await Promise.allSettled([send(command), send({ ...command, requestId: randomUUID() })]);
  expect(results.filter(row => row.status === "fulfilled")).toHaveLength(1);
  expect((await production.query("SELECT * FROM pizzaos_demo_transfer_receipts")).rowCount).toBe(1);
}, 30000);

it("rechecks the source after waiting for registration and only links an existing owner", async () => {
  const { production, source, wire, exporter, send, prepare, unchanged } = await setup();
  const command = await prepare();
  const lock = await production.connect();
  try {
    await lock.query("BEGIN");
    await lock.query("SELECT pg_advisory_xact_lock(hashtext('trial:viaroma1'))");
    let notify!: () => void;
    const observed = new Promise<void>(resolve => { notify = resolve; });
    wire.send = async request => {
      const result = await exporter(request);
      notify();
      return result;
    };
    const pending = send(command);
    await observed;
    source.superadminEmails.clear();
    await lock.query("COMMIT");
    await expect(pending).rejects.toMatchObject({ statusCode: 403 });
    await unchanged();
  } finally { lock.release(true); }
  source.superadminEmails.add(admin);
  await production.query(`INSERT INTO pizzaos_restaurant_onboarding
    (id,store_id,owner_id,owner_email,trial_location,details,period_ends_at,provisioned)
    VALUES ('registration','demo','21',$1,'viaroma1',$2,now(),true)`, [email, details]);
  await expect(send(command)).rejects.toMatchObject({ statusCode: 409 });
  const read = async () => (await production.query(`SELECT row_to_json(r) AS registration,
    (SELECT jsonb_agg(document ORDER BY namespace,id) FROM ordering_entity_records) AS entities
    FROM pizzaos_restaurant_onboarding r`)).rows;
  const before = await read();
  expect(await send(await prepare())).toEqual({ status: "linked", storeId: "demo", name: "Test" });
  expect(await read()).toEqual(before);
  expect((await production.query("SELECT * FROM ordering_menu_images")).rowCount).toBe(1);
}, 30000);

it("rejects replaced identities and a production revocation during directory lookup", async () => {
  const { sandbox, adapter, demos, send, prepare, target, exporter, wire, unchanged } = await setup();
  const command = await prepare();
  await sandbox.query("UPDATE users SET email='previous@example.test' WHERE id=11");
  await sandbox.query('INSERT INTO users(id,email,"emailVerified") VALUES (12,$1,now())', [email]);
  demos.set("demo", { ownerId: "12", ownerEmail: email });
  await expect(send(command)).rejects.toMatchObject({ statusCode: 409 });
  wire.send = async request => {
    const response = await exporter(request);
    target.superadminEmails.clear();
    return response;
  };
  await expect(adapter.directory("20")).rejects.toMatchObject({ statusCode: 403 });
  await unchanged();
}, 30000);

it("does not consume an existing direct registration for another address", async () => {
  const { production, send, prepare, wire, exporter } = await setup(4);
  const batches: number[] = [];
  wire.send = async request => {
    const reply = await exporter(request) as { body: string };
    const count = reply.body.match(/"bytes":/g)?.length;
    if (count) batches.push(count);
    return reply;
  };
  await production.query(`INSERT INTO pizzaos_restaurant_onboarding
    (id,store_id,owner_id,owner_email,trial_location,details,provisioned)
    VALUES ('registration','demo','21',$1,'viaroma2',$2,true)`, [email, { ...details, address: "Via Roma 2" }]);
  expect((await send(await prepare())).status).toBe("created");
  expect(batches).toEqual([4, 1]);
  expect((await production.query("SELECT trial_location,transferred FROM pizzaos_restaurant_onboarding ORDER BY trial_location")).rows)
    .toEqual([{ trial_location: "viaroma1", transferred: true }, { trial_location: "viaroma2", transferred: false }]);
}, 30000);

it.each(["sandbox", "production", "preview", "status"])("rejects revocation during a blocked %s query", async side => {
  const { sandbox, production, source, target, prepare, send, unchanged } = await setup();
  const command = await prepare();
  if (side === "status") await send(command);
  const lock = await (side === "sandbox" ? sandbox : production).connect();
  try {
    await lock.query("BEGIN");
    if (side === "preview") await lock.query("SELECT pg_advisory_xact_lock(hashtext('trial:viaroma1'))");
    else if (side === "status") await lock.query("LOCK TABLE pizzaos_demo_transfer_receipts IN ACCESS EXCLUSIVE MODE");
    else await lock.query(side === "sandbox" ? "LOCK TABLE ordering_menu_images IN ACCESS EXCLUSIVE MODE"
      : "LOCK TABLE pizzaos_demo_transfer_receipts IN SHARE MODE");
    const input = side === "preview" ? { mode: "preview", options }
      : side === "status" ? { mode: "status", requestId: command.requestId } : command;
    const result = send(input).catch((error: unknown) => error);
    try {
      await expect.poll(async () => (await lock.query(`SELECT 1 FROM pg_locks WHERE NOT granted
        AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`)).rowCount, { timeout: 5000 }).toBe(1);
      (side === "sandbox" ? source : target).superadminEmails.clear();
    } finally {
      await lock.query("COMMIT");
      await result;
    }
    expect(await result).toMatchObject({ statusCode: 403 });
    if (side !== "status") await unchanged();
  } finally { lock.release(true); }
}, 30000);

it.each([["pilot", "sandbox"], ["pilot", "production"], ["sandbox", "production"]] as const)(
  "copia selettiva %s → %s senza trasferire accessi", async (origin, destination) => {
    const source = await database(true);
    const target = await database(false);
    const a = generateKeyPairSync("ed25519");
    const b = generateKeyPairSync("ed25519");
    const release = "a".repeat(40);
    const first: CopyNetwork = { target: origin, key: a.privateKey, release, admins: new Set([admin]), peers: {} };
    const last: CopyNetwork = { target: destination, key: b.privateKey, release: "b".repeat(40), admins: new Set([admin]), peers: {} };
    const committed = new Set<string>();
    last.onSandboxCreated = async id => {
      expect((await target.query("SELECT 1 FROM ordering_entity_records WHERE namespace='ordering-stores' AND id=$1", [id])).rowCount).toBe(1);
      committed.add(id);
    };
    const from = environmentCopy(source, first);
    const to = environmentCopy(target, last);
    const unexpected = async (): Promise<never> => { throw Error("Pagamento inatteso"); };
    function server(pool: Pool, handler: typeof from) {
      const service = createOrderingService({ repository: createEntityOrderingRepository(pool), superadminEmails: [admin],
        payments: { create: unexpected, read: unexpected, cancel: unexpected, refund: unexpected, readRefund: unexpected } });
      const app = buildOrderingApp({ service, environmentCopy: handler, authenticate: async () => null, authorizeProxy: () => false });
      return { app, service };
    }
    const local = server(source, from);
    const remote = server(target, to);
    if (destination === "production") {
      await remote.app.close();
      remote.app = buildPrivateReceiver(to);
      expect((await remote.app.inject("/v1/pilot/session")).statusCode).toBe(404);
      expect((await remote.app.inject({ method: "POST", url: "/v1/internal/store-copy/pilot", payload: {} })).statusCode).toBe(403);
    }
    function wire(server: typeof local, caller: string) {
      return async (payload: { body: string; signature: string }) => {
        const response = await server.app.inject({ method: "POST", url: "/v1/internal/store-copy/" + caller, payload });
        if (response.statusCode !== 200) throw Error("Canale non disponibile");
        return response.json<unknown>();
      };
    }
    first.peers[destination] = { key: b.publicKey, send: wire(remote, origin) };
    last.peers[origin] = { key: a.publicKey, send: wire(local, destination) };
    const invitation = { requestId: randomUUID() };
    if (destination === "sandbox") {
      const url = "https://admin.sandbox.pizzaos.app/invito#token=test";
      last.issue = async (actor, id) => {
        expect(actor.email).toBe(admin);
        expect(id).toBe(invitation.requestId);
        return { url };
      };
      await expect(from.invite("11", invitation)).rejects.toThrow();
      await expect(from.invite("10", invitation)).resolves.toEqual({ url });
      last.release = "invalid";
      await expect(from.invite("10", invitation)).rejects.toThrow();
      last.release = "c".repeat(40);
      await expect(to.receive(origin, seal(first.key, { protocol: "pizzaos-sandbox-access-2", actor: admin,
        ...invitation, release, issued: Date.now(), nonce: randomUUID() }))).rejects.toThrow();
      last.issue = async () => { throw new OrderingError("revision_conflict", "Invito scaduto"); };
      await expect(from.invite("10", invitation)).rejects.toMatchObject({ code: "revision_conflict" });
    } else await expect(from.invite("10", invitation)).rejects.toThrow();
    const draft = { destination, options, name: "Copia", mode: "preview" };
    const send = (body: unknown) => from.start("10", "demo", body);
    await expect(from.start("11", "demo", draft)).rejects.toThrow();
    await expect(send({ ...draft, destination: origin })).rejects.toThrow();
    const preview = await send(draft);
    if (preview.status !== "preview") throw Error();
    const apply = { ...draft, mode: "apply", revision: preview.revision, requestId: randomUUID() };
    last.release = "d".repeat(40);
    const command = { protocol: "pizzaos-copy-1", actor: admin, origin, store: "demo", input: apply, release,
      nonce: randomUUID(), issued: Date.now() };
    for (const change of [{ protocol: "pizzaos-copy-2" }, { release: "" }, { issued: 0 }]) {
      await expect(to.receive(origin, seal(first.key, { ...command, ...change }))).rejects.toThrow();
    }
    const callback = last.peers[origin].send;
    last.peers[origin].send = async payload => {
      const signed = open(a.publicKey, await callback(payload)) as { data: { source: Record<string, unknown> } };
      signed.data.source.unsupported = true;
      return seal(a.privateKey, signed);
    };
    await expect(send(apply)).rejects.toThrow();
    last.peers[origin].send = callback;
    expect(await send({ mode: "status", destination, requestId: apply.requestId })).toEqual({ status: "absent" });
    expect(committed.size).toBe(0);
    last.admins.clear();
    await expect(send(apply)).rejects.toThrow();
    last.admins.add(admin);
    await expect(send({ ...apply, options: { ...options, photos: false } })).rejects.toThrow();
    const missing = await source.query("DELETE FROM ordering_menu_images WHERE id='logo' RETURNING bytes");
    await expect(send(apply)).rejects.toMatchObject({ code: "revision_conflict" });
    await source.query("INSERT INTO ordering_menu_images VALUES('demo','logo','image/png',$1)", [missing.rows[0].bytes]);
    const [result, again] = await Promise.all([send(apply), send(apply)]);
    expect(again).toEqual(result);
    if (result.status !== "created") throw Error();
    const expected = destination === "sandbox" ? [result.storeId] : [];
    expect([...committed]).toEqual(expected);
    committed.clear();
    last.peers[origin].send = async () => { throw Error(); };
    expect(await to.start("20", "demo", { mode: "status", destination, origin, requestId: apply.requestId })).toEqual(result);
    expect([...committed]).toEqual(expected);
    committed.clear();
    expect(await send({ mode: "status", destination, requestId: apply.requestId })).toEqual(result);
    expect([...committed]).toEqual(expected);
    await expect(send({ ...apply, name: "Altra" })).rejects.toThrow();
    const state = await createEntityOrderingRepository(target).read!(s => s,
      { kind: "store", operation: "duplicate", storeId: result.storeId });
    const copy = state.stores[result.storeId];
    expect(copy).toMatchObject({ name: "Copia", acceptingOrders: false, pendingCopySetup: true });
    expect(copy.siteVisibility?.hidden).toBe(true);
    expect((await remote.service.stores(null)).map(s => s.id)).not.toContain(copy.id);
    await expect(remote.service.catalog(copy.id, null)).rejects.toMatchObject({ code: "not_found" });
    expect((await remote.service.stores({ id: "20", email: admin, name: "Admin" })).map(s => s.id)).toContain(copy.id);
    await local.app.close();
    await remote.app.close();
    expect(copy.contactEmail).toBeUndefined();
    expect(copy.address).toBeUndefined();
    expect(copy.ingredients[0].stock).toBeNull();
    expect(copy.logoImageId).not.toBe("logo");
    expect((await target.query("SELECT * FROM ordering_menu_images WHERE store_id=$1", [result.storeId])).rowCount).toBe(1);
    expect((await target.query("SELECT * FROM ordering_entity_records WHERE namespace='ordering-memberships' AND store_id=$1", [result.storeId])).rowCount).toBe(0);
  });
