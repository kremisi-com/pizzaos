import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { AgentReport, ExecutionEvent } from "@pizzaos/domain";
import { snapshot, transition, workInput } from "./execution-policy";

type Task = AgentReport["tasks"][number];
const task: Task = {"id":"T041","title":"Sviluppare smistamento e lavorazione per reparto","owner":"product","collaborators":["qa","operations","tech"],"priority":"P1","criterion":"Instradamento cucina/bar/forno e avanzamento indipendente persistenti, coerenti con l'ordine.","dependencies":"T040","status":"In corso"};
const prerequisite: Task = { ...task, id: "T040", status: "Completata", dependencies: "—" };
const mixed: Task = {"id":"T005","title":"Collaudare telefono fino all'ordine","owner":"qa","collaborators":["payments","product"],"priority":"P0","criterion":"Codici ricevuti, scadenze/cooldown verificati; nuovo telefono salvato solo con prova valida; checkout accessibile.","dependencies":"T002,T003,T004","status":"In corso"};
const day = "2026-12-29";
const read = (events: ExecutionEvent[], hour = 8) =>
  snapshot([task, { ...task, id: "T002" }, prerequisite], events, day, hour, new Set());
const first = read([]).tasks[0];
const ref = { id: task.id, scope: first.scope, expected: 0, operation: randomUUID() };
const grant = { revision: 1, day, at: "", operation: ref.operation,
  value: transition(read([]), { ...ref, action: "authorize" }) };
const start = workInput.parse({ ...ref, action: "start", scopeChecked: true, readOnly: false, operation: randomUUID(),
  risk: "standard", agent: "qa", policy: 0, expected: 1 });
if (start.action !== "start") throw Error("start");
const running = { revision: 2, day, at: "", operation: start.operation, value: transition(read([grant]), start) };

const decisions: Task[] = [
  {"id":"T016","priority":"P0","title":"Chiudere obblighi privacy, operativi e fiscali","criterion":"Responsabilità, informative/condizioni, consensi, gestione richieste e obblighi della pizzeria definiti con competenze appropriate.\nPer il pilota valgono le 26 decisioni approvate, incluso il recesso online per card e abbonamenti. Restano da documentare le conferme effettive della sede e dei fornitori.","dependencies":"T001","status":"In corso","owner":"qa","collaborators":[]},
  {"id":"T017","priority":"P0","title":"Definire conservazione e recuperabilità dei dati","criterion":"Tempi per dati/storico/log, perdita dati e tempi di recupero accettabili approvati.\nParte umana confermata da Andrea. Perdita massima di 15 minuti, ripristino entro 2 ore e riconciliazione obbligatoria degli ordini pagati.","dependencies":"T016","status":"In corso","owner":"qa","collaborators":[]},
  {"id":"T052","priority":"P1","title":"Approvare offerta, piani e quote commerciali","criterion":"Prezzi, feature, quote AI/email, extra, rinnovi e recesso approvati; nessun prezzo proposto trattato come definitivo.\nParte umana confermata da Andrea. Essential / Grow / Complete al mese, rispettivamente 50 / 200 / 500 verifiche telefoniche riuscite, 500 / 2.500 / 10.000 email marketing e 5 / 20 / 50 foto AI. Extra solo su acquisto manuale, senza addebiti automatici.","dependencies":"T028,T051","status":"In corso","owner":"qa","collaborators":[]},
  {"id":"T055","priority":"P1","title":"Definire emissione fiscale del canone PizzaOS","criterion":"Obblighi e processo definiti; provider o procedura approvati prima di vendere i canoni.\nParte umana confermata da Andrea. Fatturazione manuale iniziale dei canoni PizzaOS tramite il gestionale in uso presso Kremisi, separata dalla cassa della pizzeria.","dependencies":"T016,T052","status":"In corso","owner":"qa","collaborators":[]},
];

describe("Decisioni approvate del pilota", () => {
  const graph = [{ ...prerequisite, id: "T001" }, ...decisions,
    ...["T028", "T051"].map(id => ({ ...prerequisite, id, status: "Da avviare" as const })),
    { ...task, id: "T018", dependencies: "T017" }];
  const state = (events: ExecutionEvent[] = [], tasks = graph) => snapshot(tasks, events, day, 9, new Set());

  it.each(decisions)("limita $id alla parte autorizzata anche con altre attività aperte", decision => {
    const index = graph.indexOf(decision);
    const row = state().tasks[index];
    expect(row.delegation?.kind).toBe("mixed");
    expect(row.waiting).toEqual([]);
    expect(row.current).toBeUndefined();
    const request = { ...ref, id: decision.id, scope: row.scope };
    const permit = { ...grant, value: transition(state(), { ...request, action: "authorize" }) };
    const begin = { ...start, id: decision.id, scope: row.scope };
    expect(() => transition(state([permit]), begin)).toThrow();
    const audit = { ...running, value: transition(state([permit]), { ...begin, readOnly: true }) };
    const done = transition(state([audit, permit]), { ...request, action: "inspect", expected: 2,
      policy: 0, tests: true, independent: true, readOnly: true, head: "a".repeat(40) });
    expect(done).toMatchObject({ stage: "completed", partial: true });
    const result = state([{ ...audit, revision: 3, value: done }, audit, permit]);
    expect(result.tasks[index].task).toEqual(decision);
    expect(result.tasks.at(-1)?.waiting).toEqual(["T017"]);
    for (const edit of [{ criterion: decision.criterion.split("\n")[0] }, { criterion: decision.criterion + "!" },
      { title: "Altro" }, { dependencies: "—" }, { priority: decision.priority === "P0" ? "P1" as const : "P0" as const },
      { status: "Da decidere" as const }]) {
      const changed = state([permit], graph.map(t => t === decision ? { ...t, ...edit } : t));
      expect(changed.tasks[index].eligible).toBe(false);
      expect(changed.tasks[index].current?.stage).toBe("blocked");
      expect(() => transition(changed, { ...begin, readOnly: true })).toThrow();
    }
    const incomplete = state([], graph.filter(t => t.id !== decision.dependencies.split(",")[0]));
    expect(incomplete.tasks.find(r => r.task.id === decision.id)?.waiting).toContain(decision.dependencies.split(",")[0]);
  });

  it("richiede T001 per T016 e mantiene la catena completa dopo la preparazione", () => {
    const open = state([], graph.map(t => t.id === "T001" ? { ...t, status: "In corso" } : t));
    expect(open.tasks[1].waiting).toEqual(["T001"]);
    const partial = state([], graph.map(t => t.id === "T017" ? { ...t, status: "Completata" } : t));
    expect(partial.tasks.at(-1)?.waiting).toEqual(["T017"]);
  });
});

describe("Esecuzione degli incarichi", () => {
  it("nega il consenso per un incarico umano, sconosciuto o con prerequisiti aperti", () => {
    const human: Task = {"id":"T004","title":"Configurare Meta WhatsApp e Twilio SMS nel test","owner":"payments","collaborators":["operations","tech"],"priority":"P0","criterion":"Credenziali server, template, numeri autorizzati, budget e controlli di spesa configurati.","dependencies":"T003","status":"In corso"};
    const unknown = { ...task, id: "T078" };
    const notifications: Task = {"id":"T032","title":"Collaudare notifiche nell'interfaccia","owner":"qa","collaborators":["tech","product"],"priority":"P1","criterion":"Eventi ordine, aggiornamenti remoti e recupero dopo riconnessione mostrati senza duplicati.","dependencies":"T013,T014","status":"Da avviare"};
    const state = snapshot([human, unknown, notifications, { ...prerequisite, id: "T003" }], [], day, 8, new Set());
    expect(state.tasks[0].delegation).toMatchObject({ kind: "human" });
    expect(state.tasks[1].delegation).toMatchObject({ kind: "human" });
    expect(state.tasks[2].delegation).toMatchObject({ kind: "agent" });
    expect(state.tasks[2].waiting).toEqual(["T013", "T014"]);
    for (const row of state.tasks.slice(0, 3)) {
      expect(() => transition(state, { ...ref, id: row.task.id, scope: row.scope, action: "authorize" })).toThrow();
    }
  });

  it("limita la parte mista alla verifica e conserva le dipendenze fino alla prova umana", () => {
    const tasks = [mixed, ...["T002", "T003", "T004"].map(id => ({ ...prerequisite, id })),
      { ...task, id: "T007", dependencies: "T005" }];
    const state = (events: ExecutionEvent[]) => snapshot(tasks, events, day, 8, new Set());
    const row = state([]).tasks[0];
    const request = { ...ref, id: mixed.id, scope: row.scope };
    expect(row.delegation).toMatchObject({ kind: "mixed" });
    const authorized = { ...grant, value: transition(state([]), { ...request, action: "authorize" }) };
    const begin = { ...start, id: mixed.id, scope: row.scope };
    expect(() => transition(state([authorized]), begin)).toThrow();
    const audit = transition(state([authorized]), { ...begin, readOnly: true });
    const inspection = state([{ ...running, value: audit }, authorized]);
    expect(() => transition(inspection, { ...request, expected: 2, action: "verify", policy: 0,
      independent: true, tests: true, head: "a".repeat(40), ci: 22, pr: 1 })).toThrow();
    const done = transition(inspection, { ...request, expected: 2, action: "inspect", policy: 0,
      independent: true, readOnly: true, tests: true, head: "a".repeat(40) });
    const result = state([{ ...running, revision: 3, value: done }, authorized]);
    expect(result.tasks[0].task.status).toBe("In corso");
    expect(done).toMatchObject({ stage: "completed", partial: true });
    tasks[0] = { ...mixed, criterion: "Nuovo criterio" };
    expect(state([{ ...running, revision: 3, value: done }]).tasks[0].current?.stage).toBe("blocked");
    expect(result.tasks[4].waiting).toEqual(["T005"]);
    expect(() => transition(result, { ...request, expected: 3, action: "authorize" })).toThrow();
    tasks[0] = { ...mixed, status: "Completata" };
    expect(state([]).tasks[4].waiting).toEqual([]);
  });

  it("rifiuta un consenso precedente alla classificazione o dopo la modifica del criterio", () => {
    const legacy = { ...grant, value: { ...grant.value, scope: "a".repeat(64) } };
    expect(read([legacy]).tasks[0].current?.stage).toBe("blocked");
    for (const changed of [{ ...task, dependencies: "—" }, { ...task, title: "Altro" }, { ...task, criterion: "Altro" }]) {
      const row = snapshot([changed, prerequisite], [grant], day, 8, new Set()).tasks[0];
      expect(row.eligible).toBe(false);
      expect(row.current?.stage).toBe("blocked");
    }
  });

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
    const tasks = [{ ...task, id: "T001" }, { ...prerequisite, id: "T002" },
      { ...task, id: "T003" }, { ...prerequisite, id: "T004" }];
    for (const dependencies of ["T002–T004", "T002 se necessario", "T999", "T001", "T004-T002"]) {
      const row = snapshot([{ ...tasks[0], dependencies }, ...tasks.slice(1)], [], day, 8, new Set()).tasks[0];
      expect(row.waiting.length).toBeGreaterThan(0);
      if (dependencies === "T002–T004") expect(row.waiting).toEqual(["T003"]);
    }
    for (const dependencies of ["T001", "T003", "T003 se necessario", "T999", "T002"]) {
      const indirect = [{ ...tasks[0], dependencies: "T002" }, { ...tasks[1], dependencies }, tasks[2]];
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
    expect(() => transition(read([grant]), { ...start, readOnly: true })).toThrow();
    const inspected = transition(next, complete);
    const updated = snapshot([{ ...task, criterion: "Seconda prova" }], [{ ...running, value: inspected }], day, 8, new Set());
    expect(updated.tasks[0].eligible).toBe(false);
    expect(() => transition(updated, { ...ref, action: "authorize", expected: 2, scope: updated.tasks[0].scope }))
      .toThrow();
    const renamed = snapshot([{ ...task, status: "Da avviare" }, prerequisite],
      [{ ...running, value: inspected }], day, 8, new Set());
    expect(renamed.tasks[0].current?.reason).toBe("Requisiti modificati");
    expect(transition(renamed, { ...ref, action: "authorize", expected: 2, scope: renamed.tasks[0].scope }))
      .toMatchObject({ stage: "authorized" });
    expect(() => transition(next, { ...complete, pr: 2 })).toThrow();
    expect(workInput.safeParse({ ...complete, online: false }).success).toBe(false);
    expect(transition(next, complete)).toMatchObject({ stage: "completed", run: 44 });
  });
});
