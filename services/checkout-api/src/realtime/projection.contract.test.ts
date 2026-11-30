import { describe, expect, it } from "vitest";
import { deriveRealtimeProjection } from "./projection";

function snapshot() {
  return {
    stores: {
      "store-a": { id: "store-a", products: [], ingredients: [], slots: [] },
      "store-b": { id: "store-b", products: [], ingredients: [], slots: [] },
    },
    memberships: [{ storeId: "store-a", email: "operator@example.test" }],
    orders: {
      "order-a": {
        id: "order-a", storeId: "store-a", customerId: "customer-a", status: "pending_payment",
      },
    },
    events: [],
    cursor: 0,
  };
}

describe("realtime projection public contract", () => {
  it("accepts the documented minimal snapshot without inventing grants", () => {
    expect(deriveRealtimeProjection({ stores: {}, memberships: [], orders: {}, events: [], cursor: 0 }))
      .toEqual({ revisions: [], grants: [] });
  });

  it("is deterministic and does not mutate the source snapshot", () => {
    const source = snapshot();
    const original = structuredClone(source);
    expect(deriveRealtimeProjection(source)).toEqual(deriveRealtimeProjection(structuredClone(source)));
    expect(source).toEqual(original);
  });

  it("tracks an order transition for its store and customer without invalidating the public catalog", () => {
    const source = snapshot();
    const before = deriveRealtimeProjection(source);
    source.orders["order-a"].status = "completed";
    const after = deriveRealtimeProjection(source);
    for (const [scopeKind, scopeId] of [["store", "store-a"], ["customer", "customer-a"]] as const) {
      const previous = before.revisions.find((revision) => revision.scopeKind === scopeKind && revision.scopeId === scopeId && revision.topic === "orders");
      const next = after.revisions.find((revision) => revision.scopeKind === scopeKind && revision.scopeId === scopeId && revision.topic === "orders");
      expect(previous).toBeDefined();
      expect(next).toBeDefined();
      expect(next?.value).not.toBe(previous?.value);
    }
    expect(after.revisions.filter((revision) => revision.scopeKind === "public-store"))
      .toEqual(before.revisions.filter((revision) => revision.scopeKind === "public-store"));
    expect(after.revisions.filter((revision) => revision.scopeId === "store-b"))
      .toEqual(before.revisions.filter((revision) => revision.scopeId === "store-b"));
  });

  it("does not change observable revisions for cursor-only bookkeeping", () => {
    const source = snapshot();
    const before = deriveRealtimeProjection(source);
    source.cursor = 1;
    expect(deriveRealtimeProjection(source)).toEqual(before);
  });

  it("removes the store operator grant when membership is revoked", () => {
    const source = snapshot();
    const before = deriveRealtimeProjection(source);
    const grants = before.grants.filter((grant) => grant.subjectKind === "actor" && grant.scopeKind === "store" && grant.scopeId === "store-a");
    expect(grants.length).toBeGreaterThan(0);
    source.memberships = [];
    const after = deriveRealtimeProjection(source);
    for (const grant of grants) expect(after.grants).not.toContainEqual(grant);
  });

  it("grants verified email and customer identities only their relevant operational scope", () => {
    const projection = deriveRealtimeProjection(snapshot());
    expect(projection.grants).toContainEqual({ subjectKind: "actor", subjectId: "email:operator@example.test", scopeKind: "store", scopeId: "store-a", topic: "orders" });
    expect(projection.grants).toContainEqual({ subjectKind: "actor", subjectId: "id:customer-a", scopeKind: "customer", scopeId: "customer-a", topic: "orders" });
    expect(projection.grants.some((grant) => grant.subjectId === "email:operator@example.test" && grant.scopeId === "store-b")).toBe(false);
    expect(projection.grants.some((grant) => grant.subjectId === "id:customer-a" && grant.scopeKind === "store")).toBe(false);
    expect(projection.revisions.some((revision) => revision.scopeKind === "public-store" && revision.topic === "orders")).toBe(false);
  });

  it("emits revision metadata and opaque values without copying order or contact payloads", () => {
    const projection = deriveRealtimeProjection(snapshot());
    expect(projection.revisions.length).toBeGreaterThan(0);
    for (const revision of projection.revisions) {
      expect(Object.keys(revision).sort()).toEqual(["scopeId", "scopeKind", "topic", "value"]);
      expect(revision.value).toEqual(expect.any(String));
      expect(revision.value.length).toBeGreaterThan(0);
      expect(revision.value).not.toContain("operator@example.test");
      expect(revision.value).not.toContain("pending_payment");
      expect(revision.value).not.toContain("order-a");
    }
  });

  it.each([
    ["pending_payment", "awaiting_acceptance"],
    ["awaiting_acceptance", "cancelled"],
    ["pending_payment", "cancelled"],
  ])("invalidates public catalog and operator promotions when coupon use changes from %s to %s", (initialStatus, nextStatus) => {
    const base = snapshot();
    const source = {
      ...base,
      orders: {
        "order-a": {
          ...base.orders["order-a"],
          status: initialStatus,
          quote: { promotions: { coupons: [{ id: "coupon-a", code: "PRIVATE-COUPON-CODE", discountCents: 100 }] } },
        },
      },
    };
    const reserved = deriveRealtimeProjection(source);
    source.orders["order-a"].status = nextStatus;
    const released = deriveRealtimeProjection(source);
    for (const [scopeKind, topic] of [["public-store", "catalog"], ["store", "promotions"]] as const) {
      const before = reserved.revisions.find((revision) => revision.scopeKind === scopeKind && revision.scopeId === "store-a" && revision.topic === topic);
      const after = released.revisions.find((revision) => revision.scopeKind === scopeKind && revision.scopeId === "store-a" && revision.topic === topic);
      expect(before).toBeDefined();
      expect(after).toBeDefined();
      expect(after?.value).not.toBe(before?.value);
      expect(after?.value).not.toContain("PRIVATE-COUPON-CODE");
    }
    expect(released.revisions.filter((revision) => revision.scopeId === "store-b"))
      .toEqual(reserved.revisions.filter((revision) => revision.scopeId === "store-b"));
  });
});
