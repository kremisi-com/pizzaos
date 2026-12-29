import { afterEach, expect, it, vi } from "vitest";
import { PilotOperationalPanels } from "../composition/pilot-operational-panels";
import { RiderShell } from "../composition/rider-shell";
import { render } from "./render-with-admin-toasts";
import { act, cleanup, renderHook, screen } from "@testing-library/react";
import { usePilotUpdates } from "../composition/use-pilot-updates";

afterEach(() => {
  cleanup();
  delete document.body.dataset.sandboxOperational;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([true, false])("aggiorna solo in primo piano e senza provider in Sandbox, rider %s", rider => {
  vi.useFakeTimers();
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  document.body.dataset.sandboxOperational = "1";
  const poll = vi.fn();
  const update = vi.fn();
  const hook = renderHook(() => usePilotUpdates([{ kind: rider ? "rider" : "store", id: "test" }], update, rider, poll));
  act(() => vi.advanceTimersByTime(10000));
  expect(poll).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue("hidden");
  act(() => { vi.advanceTimersByTime(20000); window.dispatchEvent(new Event("focus")); });
  expect(poll).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue("visible");
  act(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("focus")); });
  expect(poll).toHaveBeenCalledTimes(3);
  hook.unmount();
  vi.advanceTimersByTime(20000);
  expect(poll).toHaveBeenCalledTimes(3);
  expect(request).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

it("non interrompe il ciclo rider quando la prima lettura supera dieci secondi", async () => {
  vi.useFakeTimers();
  document.body.dataset.sandboxOperational = "1";
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const session = vi.fn(() => Response.json({ actor: { id: "r", email: "r@example.test", name: "Rider" }, storeIds: ["roma"] }));
  const paths: string[] = [];
  vi.stubGlobal("fetch", async (path: string) => {
    paths.push(path);
    if (path.endsWith("/session")) return session();
    if (path.endsWith("/deliveries")) {
      await new Promise(resolve => setTimeout(resolve, 12000));
      return Response.json([]);
    }
    if (path.endsWith("/load")) return Response.json({ storeId: "roma", orderIds: [], version: "v1" });
    return Response.json({}, { status: 404 });
  });
  await act(async () => { render(<RiderShell />); });
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); window.dispatchEvent(new Event("focus")); });
  expect(session).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(screen.getByText("Nessuna consegna assegnata in questo momento.")).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(8000); });
  expect(session).toHaveBeenCalledTimes(2);
  expect(paths.some(path => /tracking|push/.test(path))).toBe(false);
});

it.each([true, false])("legge rider e assegnazioni, richiede le mance solo quando previste, Sandbox %s", async sandbox => {
  if (sandbox) document.body.dataset.sandboxOperational = "1";
  const paths: string[] = [];
  vi.stubGlobal("fetch", async (path: string) => {
    paths.push(path);
    if (path.endsWith("/riders")) return Response.json([{ storeId: "roma", name: "Rider prova", active: true, id: "r", email: "r@example.test" }]);
    if (path.endsWith("/deliveries")) return Response.json([]);
    return Response.json({ message: "Percorso non disponibile." }, { status: 404 });
  });
  render(<PilotOperationalPanels tab="delivery" storeId="roma" orders={[]} store={null} onChanged={vi.fn()} refreshVersion={0} />);
  expect(await screen.findByText("Rider prova")).toBeTruthy();
  expect(screen.getByText("Disponibile")).toBeTruthy();
  expect(Boolean(screen.queryByRole("button", { name: "Indisponibile" }))).toBe(!sandbox);
  expect(paths).toContain("/api/pilot/v1/pilot/stores/roma/deliveries");
  expect(paths.some(path => path.includes("/tips"))).toBe(!sandbox);
  if (sandbox) expect(screen.queryByText("Percorso non disponibile.")).toBeNull();
});

it("continua a segnalare un errore delle assegnazioni nella Sandbox", async () => {
  document.body.dataset.sandboxOperational = "1";
  vi.stubGlobal("fetch", async (path: string) => path.endsWith("/riders") ? Response.json([]) : Response.json({}, { status: 503 }));
  render(<PilotOperationalPanels tab="delivery" storeId="roma" orders={[]} store={null} onChanged={vi.fn()} refreshVersion={0} />);
  expect((await screen.findAllByText(/Impossibile caricare le consegne/)).length).toBeGreaterThan(0);
});
