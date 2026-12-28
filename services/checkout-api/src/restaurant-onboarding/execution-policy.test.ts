import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { AgentReport, ExecutionEvent } from "@pizzaos/domain";
import { snapshot, transition, workInput } from "./execution-policy";

const task: AgentReport["tasks"][number] = { id: "T001", title: "Test", criterion: "Verifica", dependencies: "—",
  status: "Da avviare", owner: "tech", collaborators: ["qa"], priority: "P0" };
const day = "2026-12-29";
const read = (events: ExecutionEvent[], hour = 8) =>
  snapshot([task, { ...task, id: "T002" }], events, day, hour, new Set());
const first = read([]).tasks[0];
const ref = { id: task.id, scope: first.scope, expected: 0, operation: randomUUID() };
const grant = { revision: 1, day, at: "", operation: ref.operation,
  value: transition(read([]), { ...ref, action: "authorize" }) };
const start = workInput.parse({ ...ref, action: "start", scopeChecked: true, readOnly: false, operation: randomUUID(),
  risk: "standard", agent: "qa", policy: 0, expected: 1 });
if (start.action !== "start") throw Error("start");
const running = { revision: 2, day, at: "", operation: start.operation, value: transition(read([grant]), start) };

describe("Esecuzione degli incarichi", () => {
  it("applica la finestra, il limite giornaliero e una sola attività anche dopo mezzanotte", () => {
    for (const h of [7, 21, 23]) expect(() => transition(read([grant], h), start)).toThrow();
    for (const h of [8, 20]) expect(transition(read([grant], h), start)).toMatchObject({ stage: "running" });
    const old = { ...running, day: "2026-12-28", value: { ...running.value, id: "T002", scope: read([]).tasks[1].scope } };
    expect(() => transition(read([grant, old]), start)).toThrow();
    expect(() => transition(read([grant, ...Array(12).fill(running)]), start)).toThrow();
    expect(transition(read([grant, running, running, { ...running, day: old.day }]), start)).toMatchObject({ agent: "qa" });
    expect(() => transition(read([running, grant]), start)).toThrow();
  });
  it("non interpreta condizioni aperte o solo gli estremi di un intervallo", () => {
    const tasks = [task, { ...task, id: "T002", status: "Completata" as const },
      { ...task, id: "T003" }, { ...task, id: "T004", status: "Completata" as const }];
    for (const dependencies of ["T002–T004", "T002 se necessario", "T999", "T001", "T004-T002"]) {
      const row = snapshot([{ ...task, dependencies }, ...tasks.slice(1)], [], day, 8, new Set()).tasks[0];
      expect(row.waiting.length).toBeGreaterThan(0);
      if (dependencies === "T002–T004") expect(row.waiting).toEqual(["T003"]);
    }
    for (const dependencies of ["T001", "T003", "T003 se necessario", "T999", "T002"]) {
      const indirect = [{ ...task, dependencies: "T002" }, { ...tasks[1], dependencies }, tasks[2]];
      expect(snapshot(indirect, [], day, 8, new Set()).tasks[0].waiting).toEqual(["T002"]);
    }
    const blocked = read([grant]);
    blocked.tasks[0].waiting = ["T003"];
    expect(() => transition(blocked, start)).toThrow();
  });
  it("la pausa e la revoca sopravvivono ai tentativi tardivi", () => {
    const event = { ...grant, revision: 3, value: { paused: true } };
    const state = read([event, running, grant]);
    const correct = { ...ref, action: "correct" as const, expected: 2, policy: 3 };
    expect(() => transition(state, correct)).toThrow();
    const value = transition(state, { ...ref, expected: 2, action: "revoke" });
    const next = read([{ ...event, revision: 5, value: { paused: false } }, { ...event, revision: 4, value }, running]);
    expect(() => transition(next, { ...correct, expected: 4, policy: 5 })).toThrow();
    expect(() => transition(read([grant]), { ...start, scope: "a".repeat(64) })).toThrow();
    expect(() => transition(read([grant]), { ...start, agent: "payments" } as typeof start)).toThrow();
  });
  it("dopo due correzioni impone un nuovo intervento umano", () => {
    const history = [running, grant];
    for (let count = 0; count <= 2; count++) {
      const value = transition(read(history), { ...ref, policy: 0, expected: count + 2, action: "correct" });
      expect(value).toMatchObject({ stage: count < 2 ? "correction" : "blocked" });
      history.unshift({ ...running, revision: count + 3, value });
    }
    expect(() => transition(read(history), { ...ref, policy: 0, expected: 5, action: "correct" })).toThrow();
  });
  it("richiede revisione, test e prova online sulla coppia PR e commit", () => {
    const change = { ...ref, policy: 0, action: "verify" as const, expected: 2, pr: 1,
      tests: true as const, independent: true as const, ci: 22, head: "a".repeat(40) };
    expect(workInput.safeParse({ ...change, independent: false }).success).toBe(false);
    expect(workInput.safeParse({ ...start, risk: "critical" }).success).toBe(false);
    const verified = transition(read([running]), change);
    const next = read([{ ...running, revision: 3, value: verified }]);
    const complete = { ...ref, action: "complete" as const, expected: 3, policy: 0, pr: 1,
      head: change.head, release: "d".repeat(40), online: true as const, run: 44 };
    const correction = transition(next, { ...ref, action: "correct", expected: 3, policy: 0 });
    const inspect = { ...ref, action: "inspect" as const, tests: true as const, independent: true as const,
      expected: 4, policy: 0, head: change.head, readOnly: true as const };
    expect(() => transition(read([{ ...running, revision: 4, value: correction }]), inspect)).toThrow();
    const audit = transition(read([grant]), { ...start, readOnly: true });
    const inspection = read([{ ...running, value: audit }]);
    expect(() => transition(inspection, change)).toThrow();
    const inspected = transition(inspection, { ...inspect, expected: 2 });
    expect(inspected).toMatchObject({ stage: "completed" });
    const updated = snapshot([{ ...task, criterion: "Seconda prova" }], [{ ...running, value: inspected }], day, 8, new Set());
    expect(updated.tasks[0].current?.reason).toBe("Requisiti modificati");
    expect(transition(updated, { ...ref, action: "authorize", expected: 2, scope: updated.tasks[0].scope }))
      .toMatchObject({ stage: "authorized" });
    expect(() => transition(next, { ...complete, pr: 2 })).toThrow();
    expect(workInput.safeParse({ ...complete, online: false }).success).toBe(false);
    expect(transition(next, complete)).toMatchObject({ stage: "completed", run: 44 });
  });
});
