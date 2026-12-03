import { randomBytes } from "node:crypto";
import { createRealtime, rawSql } from "@neon/realtime/server";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Pool } from "pg";
import type { IndividualActor, PromotionCoupon, UpdateScope, UpdateScopeKind, UpdateSignal } from "@pizzaos/domain";
import { nextCalendarDay, upcomingOrderSlots } from "../order-calendar";
import { emptyOrderingState } from "../postgres-repository";
import type { OrderingRepository, OrderingState } from "../ordering-contract";
import { OrderingError } from "../ordering-service";
import { findOrderingSite, orderingSubdomainForOrigin } from "../ordering-sites";
import { readOrdering } from "../ordering-read";
import { groupStoreId } from "../group/group-service";
import { digest } from "./projection";

export interface RealtimeHttpOptions {
  pool: Pool; repository: OrderingRepository; url: string; secret: string; database: string; superadminEmails: string[];
  authenticate(request: FastifyRequest): Promise<IndividualActor | null>;
  orderingDomain?: string; origins: string[];
}
const kinds: readonly UpdateScopeKind[] = ["public-store", "store", "customer", "group", "rider"];
function cookie(request: FastifyRequest, name: string): string | undefined {
  const parts = (request.headers.cookie ?? "").split(";").map(part => part.trim().split(/=(.*)/s));
  try {
    const value = parts.find(([key]) => key === name)?.[1];
    return value ? decodeURIComponent(value) : undefined;
  } catch { return undefined; }
}
function sessionCookie(request: FastifyRequest): string {
  for (const name of ["__Secure-authjs.session-token", "authjs.session-token"]) {
    const full = cookie(request, name); if (full) return full;
    let result = "";
    for (let chunk = 0; chunk < 20; chunk++) { const part = cookie(request, `${name}.${chunk}`); if (!part) break; result += part; }
    if (result) return result;
  }
  return "";
}

/** Mint a capability for concrete scopes; the actual live query repeats session and grant authorization. */
export function registerRealtimeRoutes(app: FastifyInstance, options: RealtimeHttpOptions): void {
  const realtime = createRealtime({ secret: options.secret, db: options.database });
  const superadmins = new Set(options.superadminEmails.map(email => email.trim().toLowerCase()));
  async function authorize(request: FastifyRequest, reply: FastifyReply) {
    reply.header("cache-control", "no-store");
    const origin = request.headers["x-pizzaos-origin"];
    if (typeof origin !== "string" || request.headers.origin !== origin) throw new OrderingError("forbidden", "Origine non consentita.");
    const body = request.body;
    if (!body || typeof body !== "object" || !("scopes" in body) || !Array.isArray(body.scopes) || body.scopes.length === 0 || body.scopes.length > 16 || Object.keys(body).some(key => key !== "scopes")) throw new OrderingError("invalid_input", "Ambiti aggiornamento non validi.");
    const actor = await options.authenticate(request);
    let guest = cookie(request, "pizzaos-group-access");
    if (guest && !/^[A-Za-z0-9_-]{32,100}$/.test(guest)) guest = undefined;
    const needsGuest = !actor && body.scopes.some(input => input && typeof input === "object" && input.kind === "customer" && input.id === "self");
    if (!guest && needsGuest) {
      guest = randomBytes(32).toString("base64url");
      reply.header("set-cookie", `pizzaos-group-access=${guest}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${origin.startsWith("https:") ? "; Secure" : ""}`);
    }
    const guestId = guest ? digest(guest) : "";
    const riderRequest = request.routeOptions.url?.includes("/rider/") === true;
    const subdomain = !options.origins.includes(origin) ? orderingSubdomainForOrigin(origin, options.orderingDomain) : undefined;
    if (!options.origins.includes(origin) && !subdomain) throw new OrderingError("forbidden", "Origine non consentita.");
    const tenant = subdomain ? (await findOrderingSite({ domain: options.orderingDomain ?? "", origins: options.origins, repository: options.repository }, subdomain))?.storeId : undefined;
    if (subdomain && !tenant) throw new OrderingError("not_found", "Sede non disponibile.");
    const subjects = actor ? [`id:${actor.id}`, `email:${actor.email.toLowerCase()}`] : [];
    const isSuper = !!actor && superadmins.has(actor.email.toLowerCase());
    const scopes: UpdateScope[] = [];
    for (const input of body.scopes) {
      if (!input || typeof input !== "object" || typeof input.kind !== "string" || !kinds.includes(input.kind as UpdateScopeKind) || typeof input.id !== "string" || !input.id || input.id.length > 200 || Object.keys(input).some(key => key !== "kind" && key !== "id")) throw new OrderingError("invalid_input", "Ambito aggiornamento non valido.");
      const kind = input.kind as UpdateScopeKind;
      const id = input.id === "self" ? kind === "rider" ? actor ? digest(["rider", actor.email.trim().toLowerCase()]) : "" : kind === "customer" ? actor?.id ?? guestId : "" : input.id;
      if (!id || (riderRequest && kind !== "rider") || (tenant && (kind === "store" || (kind === "public-store" && id !== tenant)))) throw new OrderingError("forbidden", "Aggiornamenti non consentiti.");
      if (tenant && kind === "group") {
        const own = await readOrdering(options.repository, state => groupStoreId(state, id) === tenant,
          { kind: "group", operation: "read", groupId: id });
        if (!own) throw new OrderingError("forbidden", "Aggiornamenti non consentiti.");
      }
      if (kind === "public-store") {
        const found = await readOrdering(options.repository, state => Object.hasOwn(state.stores, id),
          { kind: "store", operation: "catalog", storeId: id });
        if (!found) throw new OrderingError("not_found", "Sede non disponibile.");
      } else if (kind === "customer" && id === (actor?.id ?? guestId)) {
        // Self context is subscribable before the first order/group exists.
      } else if (kind === "rider" && actor && id === digest(["rider", actor.email.trim().toLowerCase()])) {
        // Future activation is visible through the live grant predicate.
      } else if (!(isSuper && kind === "store")) {
        const found = await options.pool.query("SELECT 1 FROM realtime_grants WHERE scope_kind=$1 AND scope_id=$2 AND ((subject_kind='actor' AND subject_id=ANY($3::text[])) OR (subject_kind='guest' AND subject_id=$4)) LIMIT 1", [kind,id,subjects,guestId]);
        if (!found.rowCount) throw new OrderingError("forbidden", "Aggiornamenti non consentiti.");
      }
      scopes.push({ kind, id });
    }
    const unique = [...new Map(scopes.map(scope => [`${scope.kind}:${scope.id}`, scope])).values()].sort((a,b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
    // Only metadata is returned. Sessions remain a live SQL predicate, including logout deletion.
    const params: (string | boolean)[] = [actor?.id ?? "", actor?.email.toLowerCase() ?? "", guestId, sessionCookie(request), isSuper];
    const selection = unique.map(scope => { params.push(scope.kind,scope.id); return `(r.scope_kind=$${params.length-1} AND r.scope_id=$${params.length})`; }).join(" OR ");
    const query = rawSql<UpdateSignal>(`SELECT r.scope_kind AS "scopeKind",r.scope_id AS "scopeId",r.topic,r.revision::text AS revision
      FROM realtime_revisions r WHERE (${selection}) AND (
        r.scope_kind='public-store'
        OR (EXISTS(SELECT 1 FROM sessions s WHERE s."userId"::text=$1 AND s."sessionToken"=$4) AND (
          (r.scope_kind='customer' AND r.scope_id=$1)
          OR ($5::boolean AND r.scope_kind='store')
          OR EXISTS(SELECT 1 FROM realtime_grants g WHERE g.scope_kind=r.scope_kind AND g.scope_id=r.scope_id AND g.topic=r.topic AND g.subject_kind='actor' AND g.subject_id IN ('id:'||$1,'email:'||$2))))
        OR EXISTS(SELECT 1 FROM realtime_grants g WHERE g.scope_kind=r.scope_kind AND g.scope_id=r.scope_id AND g.topic=r.topic AND g.subject_kind='guest' AND g.subject_id=$3)
      ) ORDER BY r.scope_kind,r.scope_id,r.topic`, params);
    const storeIds = unique.filter(scope => scope.kind === "public-store" || scope.kind === "store").map(scope => scope.id);
    const now = Date.now();
    let nextBoundaryAt: number | undefined;
    if (storeIds.length) {
      type CalendarReadState = OrderingState & { promotions?: { coupons?: Record<string, Pick<PromotionCoupon, "startsAt" | "endsAt">[]> } };
      const rows = await readOrdering(options.repository, (state: CalendarReadState) => storeIds.flatMap(id => {
        const store = state.stores[id];
        return store ? [{ store, calendars: state.protectedOrderCalendars, coupons: state.promotions?.coupons?.[id] ?? [] }] : [];
      }), { kind: "stores", operation: "catalogs", storeIds });
      const boundaries = rows.flatMap(({store,calendars,coupons}) => [
        nextCalendarDay(store.timeZone ?? "Europe/Rome", now),
        ...upcomingOrderSlots({...emptyOrderingState(), protectedOrderCalendars: calendars},store,now).flatMap(slot => [Date.parse(slot.startsAt), slot.endsAt ? Date.parse(slot.endsAt) : NaN]),
        ...(coupons ?? []).flatMap(coupon => [Date.parse(coupon.startsAt ?? ""),Date.parse(coupon.endsAt ?? "")])
      ]);
      nextBoundaryAt = boundaries.filter(value => value > now && Number.isFinite(value)).sort((a,b) => a-b)[0];
    }
    return { url: options.url, query: await realtime.seal({ query }), ...(nextBoundaryAt !== undefined ? { nextBoundaryAt } : {}) };
  }
  app.post("/v1/pilot/realtime/subscriptions", authorize);
  app.post("/v1/pilot/rider/realtime/subscriptions", authorize);
}
