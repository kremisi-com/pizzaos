/** Transport-neutral invalidations. Values never contain order or payment payloads. */
export type UpdateScopeKind = "public-store" | "store" | "customer" | "group" | "rider";
export type UpdateTopic = "catalog" | "configuration" | "orders" | "groups" | "context" | "promotions" | "wallet" | "emails" | "deliveries" | "access" | "analytics" | "delivery-tracking";
export interface UpdateScope { kind: UpdateScopeKind; id: string; }
export interface UpdateSignal { scopeKind: UpdateScopeKind; scopeId: string; topic: UpdateTopic; revision: string; }
export type UpdatesState = "connecting" | "live" | "stale" | "error" | "closed";
