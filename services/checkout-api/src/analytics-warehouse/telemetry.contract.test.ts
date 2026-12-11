// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import fastify from "fastify";
import { Pool } from "pg";
import { describe, expect, it, vi } from "vitest";
import { createOrderingService } from "../ordering-service";
import type { OrderingRepository } from "../ordering-contract";
import { store, TestPayments } from "../promotions/promotions.test-fixture";
import { classifyFailure } from "../diagnostics";
import { analyticsWarehouseSourceSchemaSql } from "./source-schema";
import { warehouseMenuTelemetrySchemaSql } from "./telemetry-schema";
import { readWarehouseMenuTelemetry, registerWarehouseMenuTelemetry } from "./telemetry";

const connectionString = process.env.PIZZAOS_TEST_ANALYTICS_SOURCE_URL;
if (connectionString) {
  const target = new URL(connectionString);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname) || target.pathname !== "/pizzaos_analytics_source_test") {
    throw new Error("Il test della telemetria richiede PostgreSQL locale pizzaos_analytics_source_test.");
  }
}

const catalog = {
  ...store(),
  orderingSubdomain: "roma",
  timeZone: "Europe/Rome",
  menu: { id: "menu-a", name: "Menu", sections: [{ id: "pizze", name: "Pizze", productIds: ["a", "b"] }] },
};
const origin = "https://roma.example.test";
const layoutRevision = createHash("sha256").update(JSON.stringify(["menu-a", [["pizze", "a", 0], ["pizze", "b", 1]]])).digest("hex");
const first = { sectionId: "pizze", productId: "a", position: 0 };
const second = { sectionId: "pizze", productId: "b", position: 1 };

it("legge il menu anonimo senza inizializzare il calendario operativo", async () => {
  const transact = vi.fn(async () => { throw new Error("Scrittura operativa inattesa"); });
  const repository: OrderingRepository = {
    transact,
    async read(work) {
      return work({ stores: { [catalog.id]: catalog }, memberships: [], orders: {}, idempotency: {}, events: [], cursor: 0 });
    },
  };
  const ordering = createOrderingService({ repository, payments: new TestPayments(), superadminEmails: [], activateOrderCalendar: true });
  const menu = await ordering.menuTelemetryCatalog?.(catalog.id);
  expect(menu).toMatchObject({ id: catalog.id, menu: { id: catalog.menu.id } });
  expect(transact).not.toHaveBeenCalled();
});

describe.skipIf(!connectionString)("Telemetria del menu su PostgreSQL", () => {
  it("scrive soltanto conteggi della sede nel giorno locale e li isola per epoca", async () => {
    const suffix = randomUUID().replaceAll("-", "");
    const sourceSchema = "menu_telemetry_source_" + suffix;
    const warehouseSchema = "menu_telemetry_sink_" + suffix;
    const admin = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
    const source = new Pool({ connectionString, options: "-c search_path=" + sourceSchema, connectionTimeoutMillis: 2000 });
    const warehouse = new Pool({ connectionString, options: "-c search_path=" + warehouseSchema, connectionTimeoutMillis: 2000 });
    const app = fastify();
    const menuTelemetryCatalog = vi.fn(async () => catalog);
    try {
      await admin.query(`CREATE SCHEMA "${sourceSchema}"`);
      await admin.query(`CREATE SCHEMA "${warehouseSchema}"`);
      await source.query(analyticsWarehouseSourceSchemaSql);
      await warehouse.query("CREATE TABLE warehouse_publication(id integer PRIMARY KEY,epoch uuid NOT NULL,source_bootstrapped_at timestamptz)");
      await warehouse.query(warehouseMenuTelemetrySchemaSql);
      const { rows: [{ epoch }] } = await source.query<{epoch: string}>("UPDATE warehouse_source_state SET bootstrapped_at=now() RETURNING epoch");
      await warehouse.query("INSERT INTO warehouse_publication VALUES(1,$1,now())", [epoch]);
      app.setErrorHandler((error, _request, reply) => {
        const { statusCode, code } = classifyFailure(error);
        return reply.code(statusCode).send({ code });
      });
      registerWarehouseMenuTelemetry(app, { service: { menuTelemetryCatalog }, pool: warehouse, source,
        customerOrigin: "https://client.example.test", orderingDomain: "example.test", now: () => new Date("2026-10-25T23:10:00Z") });
      const valid = { menuId: "menu-a", layoutRevision, events: [
        { ...first, kind: "impression" }, { ...first, kind: "click" }, { ...first, kind: "click" },
        { ...second, kind: "impression" },
      ] };
      const target = "/v1/pilot/stores/store-a/menu-telemetry";
      const post = (payload: object, headers: Record<string, string> = {}) => app.inject({
        method: "POST", url: target, headers: { origin, "x-pizzaos-origin": origin, ...headers }, payload,
      });
      expect((await post(valid, { origin: "https://other.invalid" })).statusCode).toBe(403);
      expect((await post(valid, { cookie: "session=private" })).statusCode).toBe(403);
      expect((await post(valid, { authorization: "Bearer private" })).statusCode).toBe(403);
      expect((await post({ ...valid, userId: "private" })).statusCode).toBe(400);
      expect((await post({ ...valid, events: [{ ...valid.events[0], coordinates: [1, 2] }] })).statusCode).toBe(400);
      expect((await post({ ...valid, events: Array.from({ length: 31 }, () => valid.events[0]) })).statusCode).toBe(400);
      expect(menuTelemetryCatalog).not.toHaveBeenCalled();
      expect((await post(valid, { origin: "https://milano.example.test", "x-pizzaos-origin": "https://milano.example.test" })).statusCode).toBe(404);
      expect((await post({ ...valid, events: [{ ...valid.events[0], position: 99 }] })).statusCode).toBe(400);
      expect((await post({ ...valid, layoutRevision: "0".repeat(64) })).statusCode).toBe(204);

      expect((await post(valid)).statusCode).toBe(204);
      expect((await post(valid)).statusCode).toBe(204);
      const query = { storeId: "store-a", fromDate: "2026-10-26", throughDate: "2026-10-26" };
      const read = () => readWarehouseMenuTelemetry(warehouse, source, query);
      expect(await read()).toEqual({ ...query, truncated: false, cells: [
        { ...first, menuId: "menu-a", layoutRevision, impressions: 2, clicks: 4 },
        { ...second, menuId: "menu-a", layoutRevision, impressions: 2, clicks: 0 },
      ] });
      expect(await readWarehouseMenuTelemetry(warehouse, source, { ...query, storeId: "store-other" }))
        .toMatchObject({ cells: [] });
      expect(await readWarehouseMenuTelemetry(warehouse, source, { ...query, fromDate: "2026-10-25", throughDate: "2026-10-25" }))
        .toMatchObject({ cells: [] });

      const { rows: [{ epoch: newEpoch }] } = await source.query<{epoch: string}>(
        "UPDATE warehouse_source_state SET epoch=gen_random_uuid(),bootstrapped_at=NULL RETURNING epoch");
      expect(await read()).toBeNull();
      expect((await post(valid)).statusCode).toBe(204);
      await source.query("UPDATE warehouse_source_state SET bootstrapped_at=now()");
      expect(await read()).toBeNull();
      expect((await post(valid)).statusCode).toBe(204);
      await warehouse.query("UPDATE warehouse_publication SET epoch=$1,source_bootstrapped_at=now()", [newEpoch]);
      expect(await read()).toMatchObject({ cells: [] });
      expect((await post(valid)).statusCode).toBe(204);
      expect(await read()).toMatchObject({ cells: [{ impressions: 1, clicks: 2 }, { impressions: 1, clicks: 0 }] });
    } finally {
      await app.close();
      await source.end();
      await warehouse.end();
      await admin.query(`DROP SCHEMA IF EXISTS "${sourceSchema}" CASCADE`);
      await admin.query(`DROP SCHEMA IF EXISTS "${warehouseSchema}" CASCADE`);
      await admin.end();
    }
  });
});
