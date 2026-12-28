import { randomUUID } from "node:crypto";
import type { ExecutionEvent, Finding, PlanningEvent } from "@pizzaos/domain";
import { expect, it } from "vitest";
import { agent } from "./agent-reports";
import { snapshot, executionChange, workInput } from "./execution-policy";
import { apply, type PlanChange } from "./planning-actions";

const day = "2026-12-29";
const f: Finding = { agent:"product", category:"Grafica", title:"Spaziatura pulsanti", criterion:"8px tra pulsanti",
  priority:"P1", proof:"Contigui a 390px", reason:"Leggibilità", goal:"", risk:"light" };
function setup() {
  const events: PlanningEvent[] = [], history: ExecutionEvent[] = [];
  const read = (hour=8) => snapshot([],history,day,hour,new Set(),events);
  const plan = read().planning;
  const goal = plan.vision.goals.split("\n")[0];
  const review = workInput.parse({ action:"review", agent:"product", title:"Verifica pulsanti", head:"a".repeat(40),
    votes:agent.options.slice(1).map(agent => ({ agent,review:agent==="product",reason:"Verifica" })),
    expected:0,policy:0,operation:randomUUID(),reason:"Layout",goal,catalog:plan.catalog,vision:0 });
  function send(change: PlanChange) {
    for (const value of apply(read(),change)) {
      const base = { revision:read().planning.version+1, at:"",operation:randomUUID(),day };
      if ("planning" in value) events.unshift({ ...base,value:value.planning });
      else history.unshift({ ...base,value });
    }
  }
  function finish(findings: Finding[]) {
    const row = read().tasks[0];
    send({ action:"inspect", id:row.task.id, expected:row.revision, policy:0, operation:randomUUID(),
      scope:row.scope,readOnly:true, independent:true,tests:true,head:"a".repeat(40),findings });
  }
  return { send,read,review,finish,item:{ ...f,goal } };
}
it("separa comandi owner e publisher e conta una revisione anche senza proposte", () => {
  const { read,review,send,finish } = setup();
  expect(executionChange.safeParse(review).success).toBe(false);
  expect(workInput.safeParse({ action:"vision",vision:read().planning.vision,operation:randomUUID(),expected:0 }).success).toBe(false);
  expect(() => apply(read(21),review)).toThrow();
  send(review);
  expect(() => send(review)).toThrow();
  finish([]);
  expect(read().planning.reviewsToday).toBe(1);
  expect(read().planning.proposals).toHaveLength(0);
});
it("autorizza solo interventi ammessi, impedisce duplicati e invalida consensi con la Vision", () => {
  const { read,review,send,finish,item } = setup();
  send(review);
  expect(() => finish([item,{ ...item, title:item.title.toUpperCase() }])).toThrow();
  finish([item,{ ...item,title:"Cambia permessi",criterion:"Altro" },
    { ...item,title:"Rivedi cosa",criterion:"Ordine",risk:"standard" }]);
  const plan = read().planning;
  expect(plan.proposals.map(p => p.decision)).toEqual(["pending","blocked","auto"]);
  const choice = { action:"approve" as const,vision:0,operation:randomUUID() };
  const [pending,blocked,auto] = plan.proposals;
  expect(() => send({ ...choice,id:blocked.id,expected:blocked.revision })).toThrow();
  send({ ...choice,action:"defer",id:pending.id,expected:pending.revision });
  expect(() => send({ ...choice,id:pending.id,expected:pending.revision })).toThrow();
  const current = () => read().tasks.find(t => t.task.id===auto.id);
  expect(current()?.current?.stage).toBe("authorized");
  send({ action:"vision",expected:0,operation:randomUUID(),vision:{ ...plan.vision,priorities:"Prima affidabilità" } });
  expect(current()?.current?.stage).toBe("blocked");
  expect(current()?.eligible).toBe(false);
});
it("applica quote indipendenti e impedisce il superamento del limite", () => {
  const { read,review,send,finish,item } = setup();
  send(review);
  finish([item]);
  send({ action:"limits",expected:0,operation:randomUUID(),limits:{ ...read().planning.limits,reviews:1,interventions:1 } });
  expect(read().planning.reviewOpen).toBe(false);
  const row=read().tasks[1];
  const start = { action:"start" as const, id:row.task.id,expected:row.revision,scope:row.scope,operation:randomUUID(),
    policy:0,risk:"light" as const,scopeChecked:true as const,readOnly:false,agent:item.agent };
  expect(() => send({ ...start,risk:"standard" })).toThrow();
  send(start);
  expect(read().today).toBe(2);
  expect(read().open).toBe(false);
  expect(() => send(start)).toThrow();
});

it("nuova Vision durante la revisione impedisce esiti tardivi", () => {
  const { read,review,send,finish,item } = setup();
  send(review);
  send({ action:"vision",expected:0,operation:randomUUID(),vision:{ ...read().planning.vision,priorities:"P1" } });
  expect(() => finish([item])).toThrow();
  expect(read().planning.proposals).toEqual([]);
});
it("un rinvio non supera il blocco e la riattivazione non rinnova l'autorizzazione", () => {
  const { read,review,send,finish,item } = setup();
  send(review);
  finish([item,{ ...item, title:"Altra attività",criterion:"Altro criterio",risk:"uncertain" }]);
  const [blocked] = read().planning.proposals;
  expect(() => send({ action:"defer", id:blocked.id,vision:0,operation:randomUUID(),expected:blocked.revision })).toThrow();
  const limits = read().planning.limits;
  send({ action:"limits",expected:0,operation:randomUUID(),limits:{ ...limits,categories:[] } });
  send({ action:"limits",expected:read().planning.limitsRevision,operation:randomUUID(),limits });
  expect(read().tasks.find(t => t.task.title===item.title)?.current?.stage).toBe("blocked");
});
