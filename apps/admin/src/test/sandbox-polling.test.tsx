import { afterEach, expect, it, vi } from "vitest";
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
  vi.stubGlobal("fetch", async (path: string) => {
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
});
