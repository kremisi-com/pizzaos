import { timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import { createRuntimeDiagnostics } from "../sentry-reporter";
import { createAnalyticsDatabasePool } from "./database-targets";
import { runAnalyticsWarehouseTick } from "./scheduler";

function authorized(secret: string | undefined, header: string | undefined) {
  if (!secret || !header) return false;
  const actual = Buffer.from(header);
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export default async function analyticsCron(request: IncomingMessage, response: ServerResponse) {
  response.setHeader("cache-control", "no-store");
  if (process.env.ANALYTICS_WAREHOUSE_CRON_ENABLED !== "true") { response.writeHead(404).end(); return; }
  if (request.method !== "GET") { response.writeHead(405, { allow: "GET" }).end(); return; }
  if (!authorized(process.env.CRON_SECRET, request.headers.authorization)) { response.writeHead(401).end(); return; }
  const diagnostics = await createRuntimeDiagnostics();
  let source: Pool | undefined;
  let warehouse: Pool | undefined;
  try {
    source = createAnalyticsDatabasePool(process.env, "ANALYTICS_WAREHOUSE_SOURCE_URL", "SOURCE");
    warehouse = createAnalyticsDatabasePool(process.env, "ANALYTICS_WAREHOUSE_WRITER_URL", "WAREHOUSE");
    source.on("error", error => diagnostics.report(error, { operation: "warehouse_source", provider: "postgresql", category: "dependency" }));
    warehouse.on("error", error => diagnostics.report(error, { operation: "warehouse_writer", provider: "postgresql", category: "dependency" }));
    const result = await runAnalyticsWarehouseTick(source, warehouse);
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
  } catch (error) {
    diagnostics.report(error, { operation: "warehouse_tick", provider: "postgresql", category: "dependency" });
    response.writeHead(503).end();
  } finally {
    await Promise.allSettled([source?.end(), warehouse?.end()]);
    await diagnostics.flush();
  }
}
