// @vitest-environment node
import { describe, expect, it } from "vitest";
import { planRuntimeJobs } from "../jobs/planner";

const now = new Date("2026-12-04T12:00:00Z");
const member = { id: "membership", customerId: "customer", storeId: "store", status: "active", reference: "provider", startsAt: "2026-12-01T12:00:00.000Z", endsAt: "2027-01-01T12:00:00.000Z", cancelAtPeriodEnd: false };
describe("pianificazione durevole piani cliente", () => {
  it("programma la riconciliazione alla scadenza senza dipendere dal browser", () => {
    const jobs = planRuntimeJobs({ customerMemberships: { customer: member } }, now);
    expect(jobs).toMatchObject([{ kind: "customer-membership", entityId: "customer", relatedId: "store", dueAt: member.endsAt }]);
  });
  it("recupera un rimborso incerto prima della scadenza del periodo attivo", () => {
    const jobs = planRuntimeJobs({ customerMemberships: { customer: { ...member, refundRequestId: "refund" } } }, now);
    expect(jobs[0].dueAt).toBe("2026-12-04T12:00:30.000Z");
  });
  it("recupera una disdetta non confermata, poi attende la scadenza già pagata", () => {
    const pending = planRuntimeJobs({ customerMemberships: { customer: { ...member, cancelRequestId: "cancel" } } }, now);
    const confirmed = planRuntimeJobs({ customerMemberships: { customer: { ...member, cancelRequestId: "cancel", cancelAtPeriodEnd: true } } }, now);
    expect(pending[0].dueAt).toBe("2026-12-04T12:00:30.000Z");
    expect(confirmed[0].dueAt).toBe(member.endsAt);
    expect(pending[0].key).toBe(confirmed[0].key);
    expect(pending[0].fingerprint).not.toBe(confirmed[0].fingerprint);
  });
  it("un piano rimborsato non genera altri tentativi", () => {
    expect(planRuntimeJobs({ customerMemberships: { customer: { ...member, status: "refunded", refundRequestId: "refund" } } }, now)).toEqual([]);
  });
  it("il fallimento certo ferma i tentativi del rimborso, mentre un esito incerto continua anche a piano scaduto", () => {
    const failed = planRuntimeJobs({ customerMemberships: { customer: { ...member, refundRequestId: "refund", refundFailed: true } } }, now);
    expect(failed[0].dueAt).toBe(member.endsAt);
    expect(planRuntimeJobs({ customerMemberships: { customer: { ...member, status: "expired", refundRequestId: "refund", refundFailed: true } } }, now)).toEqual([]);
    const pending = planRuntimeJobs({ customerMemberships: { customer: { ...member, status: "expired", refundRequestId: "refund" } } }, now);
    expect(pending[0].dueAt).toBe("2026-12-04T12:00:30.000Z");
  });
});
