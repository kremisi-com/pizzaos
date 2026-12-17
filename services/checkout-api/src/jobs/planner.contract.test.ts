import { describe, expect, it } from "vitest";
import { planRuntimeJobs } from "./planner";

const now = new Date("2026-11-30T12:00:00.000Z");

function orderSnapshot(order: Readonly<Record<string, unknown>>) {
  return { stores: {}, memberships: [], orders: { "order-a": order }, events: [], cursor: 0 };
}

function pendingOrder(reservationExpiresAt = "2026-11-30T12:10:00.000Z") {
  return { id: "order-a", storeId: "store-a", customerId: "customer-a", status: "pending_payment", reservationExpiresAt };
}

describe("durable job planner public contract", () => {
  it("pianifica il prossimo confine di turno solo per consegne pronte", () => {
    const order = { id: "order-a", storeId: "store-a", status: "ready", cart: { mode: "delivery" } };
    const settings = { planning: { enabled: true }, exceptions: { "2026-11-30": { shifts: [{ from: 790, until: 850 }] } } };
    const input = { ...orderSnapshot(order), stores: { "store-a": { timeZone: "Europe/Rome", operationalSettings: settings } } };
    expect(planRuntimeJobs(input, now)).toMatchObject([{ kind: "order", entityId: "order-a", dueAt: "2026-11-30T12:10:00.000Z" }]);
    order.cart.mode = "pickup";
    expect(planRuntimeJobs(input, now)).toEqual([]);
    order.cart.mode = "delivery";
    order.status = "out_for_delivery";
    expect(planRuntimeJobs(input, now)).toEqual([]);
  });

  it("does not manufacture work for empty state", () => {
    expect(planRuntimeJobs({}, now)).toEqual([]);
  });

  it("schedules pending payment at the first 30 second retry", () => {
    const jobs = planRuntimeJobs(orderSnapshot(pendingOrder()), now);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: "order", entityId: "order-a", dueAt: "2026-11-30T12:00:30.000Z" });
  });

  it("does not schedule the first payment retry beyond reservation expiry", () => {
    const jobs = planRuntimeJobs(orderSnapshot(pendingOrder("2026-11-30T12:00:10.000Z")), now);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: "order", entityId: "order-a", dueAt: "2026-11-30T12:00:10.000Z" });
  });

  it("does not schedule clean completed orders", () => {
    expect(planRuntimeJobs(orderSnapshot({ id: "order-a", storeId: "store-a", customerId: "customer-a", status: "completed" }), now)).toEqual([]);
  });

  it("does not create a timer for awaiting_customer without other pending work", () => {
    expect(planRuntimeJobs(orderSnapshot({ id: "order-a", storeId: "store-a", customerId: "customer-a", status: "awaiting_customer" }), now)).toEqual([]);
  });

  it("produces stable job keys and fingerprints at the same state and time", () => {
    const source = orderSnapshot(pendingOrder());
    expect(planRuntimeJobs(source, now)).toEqual(planRuntimeJobs(structuredClone(source), new Date(now)));
    for (const job of planRuntimeJobs(source, now)) {
      expect(job.key.length).toBeGreaterThan(0);
      expect(job.fingerprint.length).toBeGreaterThan(0);
    }
  });

  it("does not include mutable order payloads or contact data in workflow jobs", () => {
    const source = orderSnapshot({ ...pendingOrder(), notes: "Cosmetic note", clientSecret: "secret-do-not-persist", email: "private@example.test" });
    const jobs = planRuntimeJobs(source, now);
    expect(jobs).toHaveLength(1);
    const serialized = JSON.stringify(jobs);
    expect(serialized).not.toContain("secret-do-not-persist");
    expect(serialized).not.toContain("private@example.test");
    expect(serialized).not.toContain("Cosmetic note");
    for (const job of jobs) {
      expect(Object.keys(job).every((key) => ["key", "kind", "entityId", "relatedId", "dueAt", "fingerprint"].includes(key))).toBe(true);
    }
  });

  it("does not change the job fingerprint for cosmetic notes", () => {
    const original = planRuntimeJobs(orderSnapshot({ ...pendingOrder(), notes: "First note" }), now);
    const changed = planRuntimeJobs(orderSnapshot({ ...pendingOrder(), notes: "Reworded note" }), now);
    expect(changed).toEqual(original);
  });
});
