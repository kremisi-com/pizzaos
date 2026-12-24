import type { AgentReport } from "@pizzaos/domain";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentsOverview } from "../features/restaurant-onboarding/agents";

beforeEach(() => { vi.spyOn(document, "hasFocus").mockReturnValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const report: AgentReport = {
  capturedAt: "2026-01-02T00:00:00Z", revision: "abcdef12", objectives: ["Obiettivo"],
  summary: "Sintesi recente",
  agents: [{ id: "qa", name: "Collaudi", mission: "Prove", assessment: "Verificare il percorso" },
    { id: "product", name: "Prodotto", mission: "Flussi", assessment: "Valutare gli accessi" }],
  tasks: [
    { id: "T010", status: "Completata", owner: "qa", collaborators: [], priority: "P0", title: "Accesso", criterion: "Verificato", dependencies: "—" },
    { id: "T011", status: "Da decidere", owner: "product", collaborators: ["qa"], priority: "P0", title: "Definire il turno", criterion: "Tempi approvati", dependencies: "T010" }
  ]
};

it("distingue priorità, collaboratori, decisioni e rapporti storici", async () => {
  render(<AgentsOverview onDenied={vi.fn()} read={async () => [report, { ...report, capturedAt: "2026-01-01T00:00:00Z", summary: "Sintesi precedente" }]} />);
  fireEvent.click(await screen.findByRole("button", { name: /Collaudi/ }));
  expect(screen.getByText("Verificato")).toBeTruthy();
  expect(screen.getByText("Collaboratori · Collaudi")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Decisioni" }));
  expect(screen.queryByText("Verificato")).toBeNull();
  expect(screen.getByText("Tempi approvati")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Cronologia" }));
  fireEvent.click(screen.getByText("Sintesi precedente"));
  expect(screen.getByText(/Rapporto storico/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Torna al più recente" }));
  expect(screen.getByText("Sintesi recente")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Aperte/ }));
  expect(screen.queryByText("Verificato")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "T999" } });
  expect(screen.getByText("Nessuna attività corrispondente.")).toBeTruthy();
});

it("mostra Sentry subito dopo la Squadra nella panoramica", async () => {
  render(<AgentsOverview onDenied={vi.fn()} read={async () => [report]}
    sentry={<section aria-label="Sentry"><h2>Sentry</h2></section>} />);
  const squad = await screen.findByRole("heading", { name: "Squadra" });
  const sentry = screen.getByRole("region", { name: "Sentry" });
  expect(squad.compareDocumentPosition(sentry) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Attività" }));
  expect(screen.queryByRole("region", { name: "Sentry" })).toBeNull();
});

it("attende il focus se la panoramica termina mentre è attiva una finestra diversa", async () => {
  vi.mocked(document.hasFocus).mockReturnValue(false);
  const read = vi.fn(async () => [report]);
  render(<AgentsOverview read={read} onDenied={vi.fn()} />);
  fireEvent(document, new Event("visibilitychange"));
  expect(read).not.toHaveBeenCalled();
  vi.mocked(document.hasFocus).mockReturnValue(true);
  fireEvent(window, new Event("focus"));
  expect(await screen.findByText("Sintesi recente")).toBeTruthy();
  expect(read).toHaveBeenCalledOnce();
});

it("oscura la finestra affiancata e scarta la risposta precedente dopo il cambio di account", async () => {
  let complete: (() => void) | undefined;
  const late = new Promise<AgentReport[]>(resolve => { complete = () => resolve([report]); });
  const denied = vi.fn();
  const read = vi.fn().mockResolvedValueOnce([report]).mockReturnValueOnce(late).mockRejectedValueOnce({ status: 403 });
  render(<AgentsOverview read={read} onDenied={denied} />);
  expect(await screen.findByText("Sintesi recente")).toBeTruthy();
  fireEvent(window, new Event("blur"));
  expect(screen.queryByText("Sintesi recente")).toBeNull();
  fireEvent(window, new Event("focus"));
  fireEvent(window, new Event("blur"));
  fireEvent(window, new Event("focus"));
  complete?.();
  await screen.findByRole("status");
  expect(denied).toHaveBeenCalledOnce();
  expect(screen.queryByText("Sintesi recente")).toBeNull();
});

it("mantiene disponibile il filtro anche quando nessuna attività è conclusa", async () => {
  render(<AgentsOverview read={async () => [{ ...report, tasks: [report.tasks[1]] }]} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: /Completate/ }));
  const status = screen.getByRole("combobox", { name: "Stato" });
  expect(screen.getByDisplayValue("Completata")).toBe(status);
  expect(screen.getByText("Nessuna attività corrispondente.")).toBeTruthy();
  fireEvent.change(status, { target: { value: "" } });
  expect(screen.getByText("Tempi approvati")).toBeTruthy();
});

it("riconcilia il clic senza ripeterlo quando la conferma si perde", async () => {
  const control = vi.fn().mockResolvedValueOnce({ run: null }).mockRejectedValueOnce(new Error())
    .mockResolvedValue({ run: { id: "request", status: "queued" } });
  render(<AgentsOverview read={async () => [report]} control={control} onDenied={vi.fn()} />);
  const button = await screen.findByRole("button", { name: "Avvia coordinatore" });
  fireEvent.click(button);
  await screen.findByText("In attesa di Codex");
  expect(button.hasAttribute("disabled")).toBe(true);
  expect(control.mock.calls.map(call => call[1])).toEqual([undefined, null, undefined]);
});

it("non scambia un vecchio completamento per un nuovo avvio e conserva lo storico al rientro", async () => {
  const current = { run: { id: "last", status: "completed" } };
  const control = vi.fn().mockResolvedValueOnce(current).mockRejectedValueOnce(new Error()).mockResolvedValue(current);
  const read = async () => [report, { ...report, capturedAt: "2025-01-01T00:00:00Z", summary: "Storico" }];
  render(<AgentsOverview read={read} control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Avvia coordinatore" }));
  await screen.findByText("Avvio non confermato");
  fireEvent.click(screen.getByText("Cronologia"));
  fireEvent.click(screen.getByText("Storico"));
  fireEvent(window, new Event("blur"));
  expect(screen.queryByText("Storico")).toBeNull();
  fireEvent(window, new Event("focus"));
  await screen.findByText("Storico");
});

it("conserva il tentativo incerto anche se la prima riconciliazione fallisce", async () => {
  const last = { run: { id: "last", status: "completed" } };
  const control = vi.fn().mockResolvedValueOnce(last).mockRejectedValueOnce(new Error())
    .mockRejectedValueOnce(new Error()).mockResolvedValue(last);
  render(<AgentsOverview read={async () => [report]} control={control} onDenied={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Avvia coordinatore" }));
  fireEvent.click(await screen.findByRole("button", { name: "Riprova" }));
  await screen.findByText("Avvio non confermato");
  expect(control.mock.calls.map(call => call[1])).toEqual([undefined, "last", undefined, undefined]);
});

it("distingue un errore dal primo avvio senza dati", async () => {
  const read = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce([]);
  render(<AgentsOverview onDenied={vi.fn()} read={read} />);
  fireEvent.click(await screen.findByRole("button", { name: "Riprova" }));
  expect(await screen.findByText("Nessun rapporto disponibile.")).toBeTruthy();
});

it("ordina le priorità della roadmap prima delle attività future senza perdere le condizionali", async () => {
  const tasks: AgentReport["tasks"] = [
    { ...report.tasks[1], id: "T060", priority: "Futuro", status: "Condizionale" },
    { ...report.tasks[1], id: "T030", priority: "P1" }, ...report.tasks
  ];
  render(<AgentsOverview onDenied={vi.fn()} read={async () => [{ ...report, tasks }]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Attività" }));
  expect(Array.from(document.querySelectorAll("summary b"), el => el.textContent))
    .toEqual(["P0 · T010", "P0 · T011", "P1 · T030", "Futuro · T060"]);
});
