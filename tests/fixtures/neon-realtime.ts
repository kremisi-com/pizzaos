/** Isolated fake Neon provider for SDK 0.2.2 / protocol v3 browser acceptance.
 * It emits committed in-memory revisions over a real WebSocket. Production never imports it.
 * Cloud tests separately verify Neon's SQL authorization, replication and delivery.
 */
import { createHash, randomBytes } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import type { UpdateScope, UpdateSignal } from "@pizzaos/domain";
import type { buildOrderingApp, OrderingHttpOptions } from "../../services/checkout-api/src/http-app";
import type { OrderingState } from "../../services/checkout-api/src/ordering-contract";
import { deriveRealtimeProjection, digest } from "../../services/checkout-api/src/realtime/projection";

interface Grant {
  scopes: UpdateScope[];
  actorId?: string;
  actorEmail?: string;
  guestId: string;
  superadmin: boolean;
}
interface Subscription {
  socket: WebSocket;
  liveId: string;
  grant: Grant;
  sequence: number;
  rows: Map<string, UpdateSignal>;
}
const key = (signal: Pick<UpdateSignal, "scopeKind" | "scopeId" | "topic">) => createHash("sha256")
  .update(JSON.stringify([signal.scopeKind, signal.scopeId, signal.topic])).digest("hex");
const values = (signal: UpdateSignal) => [signal.scopeKind, signal.scopeId, signal.topic, signal.revision];
const columns = ["scopeKind", "scopeId", "topic", "revision"].map(name => ({ name, type_oid: 25, typmod: -1, codec: "pg_text" }));

export function createFixtureRealtime() {
  let projection = deriveRealtimeProjection({ stores: {}, memberships: [], orders: {}, events: [], cursor: 0 });
  let transaction = 1;
  const capabilities = new Map<string, Grant>();
  const subscriptions = new Set<Subscription>();
  const tracking = new Map<string, number>();
  const frame = (socket: WebSocket, payload: unknown) => { if (socket.readyState === 1) socket.send(JSON.stringify(payload)); };
  function rows(grant: Grant) {
    const revisions = projection.revisions.filter(signal => grant.scopes.some(scope => scope.kind === signal.scopeKind && scope.id === signal.scopeId)
      && (signal.scopeKind === "public-store" || signal.scopeKind === "customer" && signal.scopeId === (grant.actorId ?? grant.guestId)
        || signal.scopeKind === "store" && grant.superadmin || projection.grants.some(access => access.scopeKind === signal.scopeKind
          && access.scopeId === signal.scopeId && access.topic === signal.topic && (access.subjectKind === "guest" ? access.subjectId === grant.guestId
            : access.subjectId === `id:${grant.actorId}` || access.subjectId === `email:${grant.actorEmail}`))))
      .map(signal => { const update = { scopeKind: signal.scopeKind, scopeId: signal.scopeId, topic: signal.topic, revision: signal.value };
        return [key(update), update] as const; });
    const result = new Map(revisions);
    const customer = grant.actorId;
    if (customer && grant.scopes.some(scope => scope.kind === "customer" && scope.id === customer) && tracking.has(customer)) {
      const update: UpdateSignal = { scopeKind: "customer", scopeId: customer, topic: "delivery-tracking", revision: String(tracking.get(customer)) };
      result.set(key(update), update);
    }
    return result;
  }
  function publish(subscription: Subscription) {
    const next = rows(subscription.grant);
    const changes: ({ op: "upsert"; row_key: string; values: string[] } | { op: "remove"; row_key: string })[] = [];
    for (const [id, signal] of next) if (subscription.rows.get(id)?.revision !== signal.revision) changes.push({ op: "upsert", row_key: id, values: values(signal) });
    for (const id of subscription.rows.keys()) if (!next.has(id)) changes.push({ op: "remove", row_key: id });
    if (!changes.length) return;
    subscription.rows = next;
    const publication = `fixture-${++transaction}`;
    frame(subscription.socket, { type: "open", publication_id: publication });
    frame(subscription.socket, { type: "keyed_results", publication_id: publication, index: 0, txids: [String(transaction)],
      targets: [{ live_id: subscription.liveId, epoch: "1", sequence: String(subscription.sequence++) }], changes });
    frame(subscription.socket, { type: "commit", publication_id: publication, body_count: 1, frontier: { lsn: `0/${transaction.toString(16).toUpperCase()}` } });
  }
  return {
    deliveryTrackingChanged(customerId: string) {
      tracking.set(customerId, (tracking.get(customerId) ?? 0) + 1);
      for (const subscription of subscriptions) publish(subscription);
    },
    committed(state: OrderingState) {
      projection = deriveRealtimeProjection({ ...state });
      for (const subscription of subscriptions) publish(subscription);
    },
    attach(app: ReturnType<typeof buildOrderingApp>, authenticate: OrderingHttpOptions["authenticate"], state: OrderingState) {
      projection = deriveRealtimeProjection({ ...state });
      const sockets = new WebSocketServer({ noServer: true });
      app.server.on("upgrade", (request, socket, head) => {
        if (request.url !== "/_test/realtime") { socket.destroy(); return; }
        sockets.handleUpgrade(request, socket, head, connection => sockets.emit("connection", connection));
      });
      sockets.on("connection", socket => {
        let live = 0;
        frame(socket, { type: "ready" });
        socket.on("message", message => {
          const input = JSON.parse(String(message)) as Record<string, unknown>;
          if (input.type === "ping") { frame(socket, { type: "pong", token: input.token }); return; }
          if (input.type === "subscribe") {
            const grant = capabilities.get(String(input.authorization));
            if (!grant) { socket.close(4000, "Unknown fixture capability"); return; }
            const subscription: Subscription = { socket, liveId: String(++live), grant, sequence: 1, rows: rows(grant) };
            subscriptions.add(subscription);
            frame(socket, { type: "subscribed", request_id: input.request_id, live_id: subscription.liveId, epoch: "1", first_sequence: "1", columns });
            const baseline = { live_id: subscription.liveId, epoch: "1", baseline_sync_attempt: "1" };
            frame(socket, { type: "baseline_sync_start", ...baseline, scope: { kind: "all" }, mvcc: { xmin: "1", xmax: String(transaction + 1), xip: [] } });
            frame(socket, { type: "baseline_sync_batch", ...baseline, index: 0, rows: [...subscription.rows].map(([row_key, signal]) => ({ row_key, values: values(signal) })) });
            frame(socket, { type: "baseline_sync_end", ...baseline, batch_count: 1 });
          } else if (input.type === "renew") {
            const grant = capabilities.get(String(input.authorization));
            const subscription = [...subscriptions].find(item => item.socket === socket && item.liveId === input.live_id);
            if (grant && subscription) { subscription.grant = grant; frame(socket, { type: "renewed", live_id: input.live_id }); publish(subscription); }
          } else if (input.type === "unsubscribe") {
            for (const subscription of subscriptions) if (subscription.socket === socket && subscription.liveId === input.live_id) subscriptions.delete(subscription);
            frame(socket, { type: "unsubscribed", live_id: input.live_id });
          }
        });
        socket.on("close", () => { for (const subscription of subscriptions) if (subscription.socket === socket) subscriptions.delete(subscription); });
      });
      for (const route of ["/v1/pilot/realtime/subscriptions", "/v1/pilot/rider/realtime/subscriptions"]) {
        app.post<{ Body: { scopes: UpdateScope[] } }>(route, async (request, reply) => {
          const actor = await authenticate(request);
          let guest = request.headers.cookie?.match(/(?:^|;\s*)pizzaos-group-access=([^;]+)/)?.[1];
          if (!guest) {
            guest = randomBytes(32).toString("base64url");
            reply.header("set-cookie", `pizzaos-group-access=${guest}; Path=/; HttpOnly; SameSite=Lax`);
          }
          const guestId = digest(guest);
          const scopes = request.body.scopes.map(scope => ({ ...scope, id: scope.id === "self" ? scope.kind === "rider" ? digest(["rider", actor?.email.toLowerCase() ?? ""])
            : actor?.id ?? guestId : scope.id }));
          const grant: Grant = { scopes, actorId: actor?.id, actorEmail: actor?.email, guestId, superadmin: actor?.email === "superadmin@example.test" };
          const header = Buffer.from(JSON.stringify({ alg: "dir", enc: "A256GCM", v: 2 })).toString("base64url");
          const capability = `${header}..fixture.${randomBytes(24).toString("base64url")}.fixture`;
          capabilities.set(capability, grant);
          const address = app.server.address();
          if (!address || typeof address === "string") throw new Error("Fixture server is not listening");
          return reply.header("cache-control", "no-store").send({ url: `ws://127.0.0.1:${address.port}/_test/realtime`,
            query: { capability, expiresAt: Date.now() + 60_000, queryFingerprint: digest(grant) } });
        });
      }
      app.addHook("onClose", async () => { for (const client of sockets.clients) client.terminate(); sockets.close(); });
    },
  };
}
