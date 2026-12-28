import type { ExecutionChange, ExecutionState } from "@pizzaos/domain";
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
