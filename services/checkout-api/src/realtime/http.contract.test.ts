// @vitest-environment node
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import Fastify, { type FastifyInstance } from "fastify";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { registerRealtimeRoutes } from "./http";
import { activateOrderingEntityStorage, convertOrderingStorage, createEntityOrderingRepository, entityOrderingSchemaSql } from "../entity-ordering-repository";

const schema = `realtime_http_contract_${randomUUID().replaceAll("-", "")}`;
const secret = `nrt_live_1${Buffer.alloc(32, 7).toString("base64url")}`;
const origin = "https://store-a.pizzaos.app";
const headers = { origin, "x-pizzaos-origin": origin };
const actor = { id: "customer-a", email: "operator@example.test", name: "Contract actor" };
let authenticated = true;
let admin: Pool;
let pool: Pool;
let app: FastifyInstance;

beforeAll(async () => {
  const databaseUrl = process.env.PIZZAOS_TEST_DATABASE_URL;
  if (!databaseUrl || new URL(databaseUrl).pathname !== "/pizzaos_individual_test") {
    throw new Error("PIZZAOS_TEST_DATABASE_URL must target pizzaos_individual_test");
  }
  admin = new Pool({ connectionString: databaseUrl });
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
  await pool.query(await readFile(new URL("../schema.sql", import.meta.url), "utf8"));
  await pool.query(entityOrderingSchemaSql);
  const preview = await convertOrderingStorage(pool, { environment: "test", apply: false });
  await convertOrderingStorage(pool, { environment: "test", apply: true, expectedSourceHash: preview.sourceHash });
  await activateOrderingEntityStorage(pool, { environment: "test", expectedSourceHash: preview.sourceHash, writersStopped: true });
  app = Fastify();
  await registerRealtimeRoutes(app, {
    pool, repository: createEntityOrderingRepository(pool), url: "https://realtime.example.test", secret, database: "pizzaos_individual_test",
    superadminEmails: [], origins: [origin], orderingDomain: "pizzaos.app",
    authenticate: async () => authenticated ? actor : null,
  });
  await app.ready();
});

beforeEach(async () => {
  authenticated = true;
  await pool.query("TRUNCATE realtime_revisions, realtime_grants");
});

afterAll(async () => {
  await app?.close();
  await pool?.end();
  if (admin) {
    await admin.query(`DROP SCHEMA ${schema} CASCADE`);
    await admin.end();
  }
});

function subscribe(scopes: readonly { kind: string; id: string }[]) {
  return app.inject({ method: "POST", url: "/v1/pilot/realtime/subscriptions", headers, payload: { scopes } });
}

describe("realtime subscription HTTP public contract", () => {
  it.each([
    {}, { scopes: "customer" }, { scopes: [{ kind: "unknown", id: "self" }] },
    { scopes: [{ kind: "customer" }] }, { scopes: [{ kind: "customer", id: "" }] },
  ])("rejects malformed scope input with 400: %j", async (payload) => {
    const response = await app.inject({ method: "POST", url: "/v1/pilot/realtime/subscriptions", headers, payload });
    expect(response.statusCode).toBe(400);
  });

  it("rejects more than sixteen requested scopes", async () => {
    const response = await subscribe(Array.from({ length: 17 }, () => ({ kind: "customer", id: "self" })));
    expect(response.statusCode).toBe(400);
  });

  it("rejects another customer's scope", async () => {
    expect((await subscribe([{ kind: "customer", id: "customer-b" }])).statusCode).toBe(403);
  });

  it("rejects a group without an authorized capability", async () => {
    expect((await subscribe([{ kind: "group", id: "group-b" }])).statusCode).toBe(403);
  });

  it("rejects a guest's attempt to access a private store scope", async () => {
    authenticated = false;
    expect((await subscribe([{ kind: "store", id: "store-a" }])).statusCode).toBe(403);
  });

  it("authorizes a customer's future self context before the first order exists", async () => {
    const response = await subscribe([{ kind: "customer", id: "self" }]);
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    const body: unknown = response.json();
    expect(body).toEqual({
      url: "https://realtime.example.test",
      query: { capability: expect.any(String), expiresAt: expect.any(Number), queryFingerprint: expect.any(String) },
    });
    expect(response.body).not.toContain(secret);
    expect(response.body).not.toContain(process.env.PIZZAOS_TEST_DATABASE_URL);
    expect(response.body).not.toContain("operator@example.test");
    expect(response.body).not.toContain("SELECT ");
    expect(response.body).not.toContain("value_hash");
  });

  it("deduplicates scopes and keeps the fingerprint stable across authorization renewal", async () => {
    const first = await subscribe([{ kind: "customer", id: "self" }]);
    const second = await subscribe([{ kind: "customer", id: "self" }, { kind: "customer", id: "self" }]);
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    const initial = first.json<{ query: { queryFingerprint: string } }>();
    const renewed = second.json<{ query: { queryFingerprint: string } }>();
    expect(renewed.query.queryFingerprint).toBe(initial.query.queryFingerprint);
  });

  it("normalizes scope order without exposing credentials in either response", async () => {
    await pool.query(
      "INSERT INTO realtime_grants(subject_kind, subject_id, scope_kind, scope_id, topic) VALUES ($1, $2, $3, $4, $5)",
      ["actor", "email:operator@example.test", "store", "store-a", "orders"],
    );
    const first = await subscribe([{ kind: "store", id: "store-a" }, { kind: "customer", id: "self" }]);
    const second = await subscribe([{ kind: "customer", id: "self" }, { kind: "store", id: "store-a" }]);
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(first.json<{ query: { queryFingerprint: string } }>().query.queryFingerprint)
      .toBe(second.json<{ query: { queryFingerprint: string } }>().query.queryFingerprint);
    for (const response of [first, second]) {
      expect(response.body).not.toContain(secret);
      expect(response.body).not.toContain(process.env.PIZZAOS_TEST_DATABASE_URL);
      expect(response.body).not.toContain("operator@example.test");
    }
  });

  it("initializes a guest's future self context using an HttpOnly cookie without exposing the cookie capability", async () => {
    authenticated = false;
    const response = await subscribe([{ kind: "customer", id: "self" }]);
    expect(response.statusCode).toBe(200);
    const cookies = response.headers["set-cookie"];
    const cookie = Array.isArray(cookies) ? cookies[0] : cookies;
    expect(cookie).toEqual(expect.any(String));
    expect(cookie).toMatch(/;\s*HttpOnly/i);
    if (typeof cookie !== "string") throw new Error("Missing guest capability cookie");
    const pair = cookie.split(";")[0];
    const value = pair.slice(pair.indexOf("=") + 1);
    expect(value.length).toBeGreaterThan(0);
    expect(response.body).not.toContain(value);
    expect(response.body).not.toContain(secret);
    const renewed = await app.inject({
      method: "POST", url: "/v1/pilot/realtime/subscriptions", headers: { ...headers, cookie: pair },
      payload: { scopes: [{ kind: "customer", id: "self" }] },
    });
    expect(renewed.statusCode).toBe(200);
    expect(renewed.json<{ query: { queryFingerprint: string } }>().query.queryFingerprint)
      .toBe(response.json<{ query: { queryFingerprint: string } }>().query.queryFingerprint);
  });

  it("does not initialize a guest cookie for a public-only subscription request", async () => {
    authenticated = false;
    const response = await subscribe([{ kind: "public-store", id: "store-a" }]);
    expect(response.headers["set-cookie"]).toBeUndefined();
  });

  it("authorizes a verified operator grant and denies it after revocation", async () => {
    await pool.query(
      "INSERT INTO realtime_grants(subject_kind, subject_id, scope_kind, scope_id, topic) VALUES ($1, $2, $3, $4, $5)",
      ["actor", "email:operator@example.test", "store", "store-a", "orders"],
    );
    expect((await subscribe([{ kind: "store", id: "store-a" }])).statusCode).toBe(200);
    expect((await subscribe([{ kind: "store", id: "store-b" }])).statusCode).toBe(403);
    await pool.query("DELETE FROM realtime_grants WHERE subject_kind = $1 AND subject_id = $2", ["actor", "email:operator@example.test"]);
    expect((await subscribe([{ kind: "store", id: "store-a" }])).statusCode).toBe(403);
  });
});
