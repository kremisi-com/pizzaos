/** Host-routing acceptance fixture; never imported by production. No real credentials or email. */
import { createServer } from "node:http";

const origins = new Set(["http://admin.localhost:3202", "http://rider.localhost:3202"]);
const store = {
  id: "roma", name: "Roma", latitude: 45.611828, longitude: 8.852122, timeZone: "Europe/Rome",
  acceptingOrders: true, deliveryBands: [], ingredients: [], products: [], slots: [],
  orderSchedule: {
    revision: 1,
    days: Array.from({ length: 7 }, (_, index) => ({
      weekday: index + 1,
      windows: [
        { startMinute: 19 * 60, endMinute: 19 * 60 + 30, capacity: 2 },
        { startMinute: 19 * 60 + 30, endMinute: 20 * 60, capacity: 1 },
        { startMinute: 20 * 60, endMinute: 20 * 60 + 25, capacity: 1 },
        { startMinute: 21 * 60, endMinute: 21 * 60 + 30, capacity: 20 }
      ]
    }))
  }
};
const server = createServer((request, response) => {
  response.setHeader("content-type", "application/json");
  response.setHeader("cache-control", "no-store");
  if (request.url === "/health") { response.end('{}'); return; }
  const origin = String(request.headers["x-pizzaos-origin"]);
  if (!origins.has(origin) || request.headers["x-pizzaos-proxy-secret"] !== "operational-domains-test-proxy-secret") {
    response.writeHead(403); response.end('{}'); return;
  }
  const role = request.headers.cookie?.match(/(?:^|;\s*)host-test-role=([^;]+)/)?.[1];
  const demo = origin === "http://admin.localhost:3202" && /(?:^|;\s*)pizzaos\.demo-session=host-test-demo(?:;|$)/.test(request.headers.cookie ?? "");
  const actor = role ? { id: role, email: `${role}@example.test`, name: role } : null;
  const path = request.url?.split("?")[0];
  const json = (value: unknown) => response.end(JSON.stringify(value));
  if (path === "/v1/pilot/session") {
    if (demo) { response.writeHead(403); json({ code: "demo_session" }); return; }
    json({ actor, superadmin: role === "superadmin", storeIds: role === "operator" ? ["roma"] : [] }); return;
  }
  if (path === "/v1/pilot/rider/session") { json({ actor, storeIds: role === "rider" ? ["roma"] : [] }); return; }
  if (path === "/api/pilot/auth/csrf") { json({ csrfToken: "test-csrf" }); return; }
  if (path === "/api/pilot/auth/demo") { json({ enabled: demo, active: demo }); return; }
  if (path === "/api/pilot/auth/mode") { json({ mode: demo ? "demo" : "live" }); return; }
  if (path === "/api/pilot/auth/signin/google") {
    let body = "";
    request.on("data", chunk => { body += String(chunk); });
    request.on("end", () => {
      const callback = new URLSearchParams(body).get("callbackUrl") ?? "/";
      const destination = new URL(callback, origin);
      response.writeHead(302, { location: destination.origin === origin ? destination.href : origin });
      response.end();
    });
    return;
  }
  if (path === "/v1/pilot/rider/stores/roma/load" && role === "rider" && request.method === "GET" && origin === "http://rider.localhost:3202") {
    json({ storeId: "roma", riderId: role, storeName: store.name, version: "v1", orderIds: [], availabilityVersion: null });
    return;
  }
  if (path === "/v1/pilot/rider/deliveries" && role === "rider") { json([]); return; }
  if (origin === "http://admin.localhost:3202" && !demo && request.method === "GET" && (role === "operator" || role === "superadmin")) {
    if (path === "/v1/pilot/stores") { json([store]); return; }
    if (path === "/v1/pilot/stores/roma") { json(store); return; }
    if (request.url === "/v1/pilot/orders?storeId=roma" || path === "/v1/pilot/stores/roma/groups") { json([]); return; }
  }
  response.writeHead(403); json({ code: "forbidden", message: "Accesso non consentito." });
});
server.listen(3204, "127.0.0.1");
for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => server.close());
