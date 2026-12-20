import type { AgentReport } from "@pizzaos/domain";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AgentsOverview } from "../features/restaurant-onboarding/agents";

afterEach(cleanup);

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
  render(<AgentsOverview read={async () => [report, { ...report, capturedAt: "2026-01-01T00:00:00Z", summary: "Sintesi precedente" }]} />);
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

it("distingue un errore dal primo avvio senza dati", async () => {
  const read = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce([]);
  render(<AgentsOverview read={read} />);
  fireEvent.click(await screen.findByRole("button", { name: "Riprova" }));
  expect(await screen.findByText("Nessun rapporto disponibile.")).toBeTruthy();
});
