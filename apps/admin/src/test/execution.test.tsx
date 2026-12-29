import type { AgentReport, ExecutionChange, ExecutionState } from "@pizzaos/domain";
import { AgentsOverview } from "../features/restaurant-onboarding/agents";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ExecutionPanel } from "../features/restaurant-onboarding/execution";

beforeEach(() => { vi.spyOn(document, "hasFocus").mockReturnValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const initial: ExecutionState = { planning:{
  vision:{ goals:"Prima pizzeria",priorities:"P0",constraints:"Pilota" }, visionRevision:0, limitsRevision:0,
  limits:{ total:16, reviews:4, interventions:12, proposals:3, categories:["Grafica"] },
  history:[], proposals:[], reviews:[], reviewsToday:0, interventionsToday:2, reviewOpen:true, interventionOpen:true,
  version:0,catalog:""
}, paused: false, policy: 0, today: 2, open: true, history: [], tasks: [] };

it("distingue la preparazione conclusa dalla prova umana ancora necessaria", async () => {
  const rows: ExecutionState["tasks"] = ["T016", "T017"].map(id => ({
    task: { id, title: id, criterion: "Criterio", owner: "security", collaborators: [],
      dependencies: "T001", priority: "P0", status: "In corso" },
    scope: id, eligible: true, revision: 3, waiting: [],
    current: { id, scope: id, stage: "completed", corrections: 0, partial: true },
    delegation: { kind: "mixed", human: id === "T016" ? "Riscontro sede" : "Conferma ricevuta", criterion: "Analisi locale",
      ...(id === "T017" ? { preparationOnly: true } : {}) }
  }));
  render(<ExecutionPanel control={async () => ({ ...initial, tasks: rows })} onDenied={vi.fn()} />);
  expect(await screen.findAllByText("Manca la prova umana")).toHaveLength(1);
  expect(screen.getByText("Parte dell’agente completata")).toBeTruthy();
  expect(screen.getByText("Conferma ricevuta")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Autorizza/ })).toBeNull();
});

it("condivide il consenso per la sola parte delegata e disabilita i comandi nello storico", async () => {
  const task: AgentReport["tasks"][number] = {
    id: "T005", status: "In corso", title: "Collaudo", criterion: "Prova sul telefono",
    dependencies: "T004", priority: "P0", owner: "qa", collaborators: []
  };
  const report: AgentReport = { agents: [], tasks: [task], revision: "abcdef12",
    capturedAt: "2026-12-29T08:00:00Z", summary: "Recente", objectives: ["Pilota"] };
  const row: ExecutionState["tasks"][number] = {
    task, revision: 3, scope: "a".repeat(64), waiting: [], eligible: true,
    delegation: { kind: "mixed", human: "Ricevi il codice", criterion: "Verifica le scadenze" }
  };
  let state: ExecutionState = { ...initial, tasks: [row] };
  const control = vi.fn(async (_: AbortSignal, change?: ExecutionChange) => {
    if (change) {
      const current = { id: task.id, scope: row.scope, stage: "authorized" as const, corrections: 0 };
      state = { ...state, tasks: [{ ...row, current, revision: 4 }], history: [
        { revision: 4, operation: change.operation, day: "2026-12-29", at: report.capturedAt, value: current }
      ] };
      throw Error("offline");
    }
    return state;
  });
  const historical = { ...report, capturedAt: "2026-12-28T08:00:00Z", summary: "Precedente" };
  render(<ExecutionPanel control={control} onDenied={vi.fn()}>
    <AgentsOverview read={async () => [report, historical]} onDenied={vi.fn()} />
  </ExecutionPanel>);
  fireEvent.click(await screen.findByRole("button", { name: "Attività" }));
  expect(screen.getAllByText("Mista")).toHaveLength(2);
  fireEvent.click(screen.getByText("Collaudo"));
  fireEvent.click(screen.getAllByRole("button", { name: "Autorizza solo la parte dell’agente" })[1]);
  expect(await screen.findAllByText("In coda")).toHaveLength(2);
  expect(control.mock.calls.filter(call => call[1])).toHaveLength(1);
  expect(control.mock.calls[1][1]).toMatchObject({ id: task.id, scope: row.scope, expected: 3, action: "authorize" });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: /Autorizza/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cronologia" }));
  fireEvent.click(screen.getByText("Precedente"));
  fireEvent.click(screen.getByRole("button", { name: "Attività" }));
  expect(screen.getAllByRole("checkbox", { name: "Delegabili ora" })).toHaveLength(1);
  expect(screen.getAllByText("Mista")).toHaveLength(1);
});

it("segnala il consenso superato da una modifica intermedia anche a parità di revisione e impronta", async () => {
  const task: AgentReport["tasks"][number] = { id: "T032", title: "Notifiche", priority: "P1",
    status: "Da avviare", owner: "qa", collaborators: [], criterion: "Verifica", dependencies: "T013,T014" };
  const row: ExecutionState["tasks"][number] = { task, eligible: true, revision: 0, scope: "b".repeat(64),
    waiting: [], delegation: { kind: "agent", readOnly: true } };
  let state: ExecutionState = { ...initial, tasks: [row] };
  const control = vi.fn(async (_: AbortSignal, change?: ExecutionChange) => {
    if (change) {
      const value = { stage: "authorized" as const, id: task.id, scope: row.scope, corrections: 0 };
      state = { ...state, history: [{ revision: 1, operation: change.operation, day: "2026-12-29",
        at: "2026-12-29T08:00:00Z", value }], tasks: [{ ...row, revision: 1,
        current: { ...value, stage: "blocked", reason: "Requisiti modificati" } }] };
      throw Error("offline");
    }
    return state;
  });
  render(<ExecutionPanel control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByText("P1 · T032 · Notifiche"));
  fireEvent.click(screen.getByRole("button", { name: "Autorizza" }));
  expect((await screen.findByRole("alert")).textContent).toContain("Modifica non confermata");
  expect(control.mock.calls.filter(call => call[1])).toHaveLength(1);
});

it("riconosce una pausa confermata dopo risposta persa, senza reinviarla", async () => {
  let state = initial;
  const control = vi.fn(async (_: AbortSignal, change?: ExecutionChange) => {
    if (change) {
      state = { ...state, policy: 1, paused: true, history: [{ revision: 1, operation: change.operation,
        value: { paused: true }, day: "2026-12-29", at: "2026-12-29T13:00:00Z" }] };
      throw Error("offline");
    }
    return state;
  });
  render(<ExecutionPanel control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByText("Pausa"));
  await screen.findByText("Riprendi");
  expect(control.mock.calls.filter(call => call[1])).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("non conferma una richiesta superata e rimuove i dati dopo revoca", async () => {
  let denied = false;
  const onDenied = vi.fn();
  const control = vi.fn(async (_: AbortSignal, change?: ExecutionChange) => {
    if (denied) throw { status: 403 };
    if (change) throw Error("conflict");
    return initial;
  });
  render(<ExecutionPanel control={control} onDenied={onDenied} />);
  fireEvent.click(await screen.findByText("Pausa"));
  await screen.findByRole("alert");
  denied = true;
  fireEvent.focus(window);
  await waitFor(() => expect(onDenied).toHaveBeenCalledOnce());
  expect(screen.queryByText("Pausa")).toBeNull();
});


it("conserva la bozza della Vision e non adotta una revisione concorrente", async () => {
  let state = initial;
  const control = vi.fn(async (_:AbortSignal,change?:ExecutionChange) => {
    if (change) {
      state = { ...initial,planning:{ ...initial.planning,visionRevision:2 } };
      throw Error("conflict");
    }
    return state;
  });
  render(<ExecutionPanel control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByText("Vision"));
  fireEvent.change(screen.getByLabelText("Obiettivi"),{ target:{ value:"Bozza" } });
  fireEvent.click(screen.getAllByText("Salva")[0]);
  await screen.findByText("Requisiti modificati");
  expect(screen.getByDisplayValue("Bozza")).toBeTruthy();
  expect(control.mock.calls.filter(call => call[1])).toHaveLength(1);
});

it("salva solo le quote e riconcilia la ricevuta persa", async () => {
  let state = initial;
  const control = vi.fn(async (_:AbortSignal,change?:ExecutionChange) => {
    if (change?.action==="limits") {
      const limits = change.limits;
      state = { ...initial,planning:{ ...initial.planning,limits,limitsRevision:1,
        history:[{operation:change.operation,at:"2026-12-29T13:00:00Z",value:{limits},revision:1}] } };
      throw Error("lost");
    }
    return state;
  });
  render(<ExecutionPanel control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByText("Categorie automatiche · Avvii al giorno"));
  fireEvent.change(screen.getByLabelText("Avvii al giorno"),{ target:{value:"11"} });
  fireEvent.click(screen.getAllByText("Salva")[1]);
  await screen.findByText("Avvii oggi · 2/11");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(control.mock.calls.filter(call => call[1])).toHaveLength(1);
});


it("non conferma l'approvazione superata da una revoca", async () => {
  const id = "T0000000004";
  const proposal = { id, title:"Spaziatura",criterion:"Pulsanti separati",priority:"P1" as const,agent:"product" as const,
    goal:"Prima pizzeria",proof:"Spazio assente",reason:"Leggibilità",risk:"light" as const,category:"Grafica" as const,
    vision:0,parent:"T0000000001",decision:"pending" as const,revision:4 };
  const task = { id,title:proposal.title,criterion:proposal.criterion,owner:proposal.agent,collaborators:[],
    dependencies:"—",priority:proposal.priority,status:"Da avviare" as const };
  const row = { task,scope:"q",eligible:false,waiting:[],revision:4 };
  let state:ExecutionState = { ...initial,tasks:[row],planning:{ ...initial.planning,proposals:[proposal] } };
  const control = vi.fn(async (_:AbortSignal,change?:ExecutionChange) => {
    if (change?.action==="approve") {
      const confirmed = { ...proposal,decision:"approved" as const,revision:5 };
      state = { ...state,planning:{ ...state.planning,proposals:[confirmed],history:[
        { operation:change.operation,revision:5,at:"2026-12-29T13:00:00Z",value:{ proposal:confirmed } }] },
        tasks:[{ ...row,revision:6,current:{ id,scope:"q",stage:"revoked",corrections:0 } }] };
      throw Error("lost");
    }
    return state;
  });
  render(<ExecutionPanel control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByText("Approva"));
  await screen.findByRole("alert");
  expect(screen.queryByText("Autorizzata")).toBeNull();
  expect(screen.getAllByText("Revocata").length).toBeGreaterThan(0);
});
