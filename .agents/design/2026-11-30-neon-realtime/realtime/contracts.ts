/** Public transport-neutral subscription contract stub; production owner is packages/domain. */
export type ScopeKind = "public-store" | "store" | "customer" | "group" | "rider";
export interface Scope { kind: ScopeKind; id: string; }
export interface Signal { scopeKind: ScopeKind; scopeId: string; topic: string; revision: string; }
export interface Subscription { url: string; query: { capability: string; expiresAt: number; queryFingerprint: string }; }
export interface UpdatesPort { authorize(scopes: Scope[]): Promise<Subscription>; }
