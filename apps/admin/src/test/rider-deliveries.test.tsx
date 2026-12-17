import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IndividualActor, RiderDelivery, RiderDeliveryApi } from "@pizzaos/domain";
import { RiderDeliveriesScreen } from "../features/rider-deliveries";
import { render } from "./render-with-admin-toasts";

const rider: IndividualActor = { id: "rider", email: "rider@example.test", name: "Rider" };
const delivery = (status: "ready" | "out_for_delivery" = "ready"): RiderDelivery => ({
  orderId: "ordine-123", storeId: "roma", storeName: "Sede Roma", status,
  storeLocation: { latitude: 41.9, longitude: 12.504 },
  address: { text: "Via Roma 1", latitude: 41.9, longitude: 12.5 }, contact: { name: "Destinatario", phone: "3331234567" },
  notes: "Citofono 3", items: [{ name: "Margherita", quantity: 2 }], cashDueCents: 1200, issue: null
});

function port(deliveries: RiderDelivery[] = [delivery()]): RiderDeliveryApi {
  return { session: vi.fn().mockResolvedValue({ actor: rider, storeIds: ["roma"] }),
    deliveries: vi.fn().mockResolvedValue(deliveries), startLoad: vi.fn().mockResolvedValue(undefined),
    availability: vi.fn().mockResolvedValue(undefined),
    load: vi.fn().mockResolvedValue({ storeId: "roma", riderId: rider.id, storeName: "Sede Roma", version: "v1",
      orderIds: deliveries.filter(item => item.status === "ready" && !item.issue).map(item => item.orderId) }),
    complete: vi.fn().mockResolvedValue(undefined), reportFailure: vi.fn().mockResolvedValue(undefined) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(accept => { resolve = accept; });
  return { promise, resolve };
}

const waypoint = (letter: string, longitude: number): RiderDelivery => ({
  ...delivery(), orderId: letter, address: { text: `Tappa ${letter}`, latitude: 41.9, longitude }
});
const a = waypoint("A", 12.499);
const b = waypoint("B", 12.503);

const renderedWaypoints = () => screen.getAllByText(/^Tappa [A-Z]$/).map(element => element.textContent);

const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
function mockGeolocation() {
  const getCurrentPosition = vi.fn<Geolocation["getCurrentPosition"]>();
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition } });
  return {
    getCurrentPosition,
    succeed(request: number, longitude: number) {
      const callback = getCurrentPosition.mock.calls[request]?.[0];
      if (!callback) throw new Error("Richiesta posizione mancante");
      const coordinates = { latitude: 41.9, longitude, accuracy: 10, altitude: null, altitudeAccuracy: null, heading: null, speed: null };
      const position = { coords: { ...coordinates, toJSON: () => coordinates }, timestamp: Date.now() };
      callback({ ...position, toJSON: () => position });
    },
    fail(request: number) {
      const callback = getCurrentPosition.mock.calls[request]?.[1];
      if (!callback) throw new Error("Callback errore posizione mancante");
      callback({ code: 1, message: "Permesso negato", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
    }
  };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
  else Reflect.deleteProperty(navigator, "geolocation");
});

describe("RiderDeliveriesScreen public contract", () => {
  it("preseleziona il carico e attende la rilettura dopo una partenza incerta", async () => {
    const items = [delivery(), { ...delivery(), orderId: "ordine-456" }];
    const api = port(items);
    const late = deferred<RiderDelivery[]>();
    vi.mocked(api.deliveries).mockResolvedValueOnce(items).mockReturnValueOnce(late.promise);
    vi.mocked(api.startLoad).mockRejectedValueOnce(new Error("network"));
    render(<RiderDeliveriesScreen api={api} loginUrl="/accesso" />);
    const selected = await screen.findAllByRole("checkbox");
    expect(selected.map(input => (input as HTMLInputElement).checked)).toEqual([true, true]);
    fireEvent.click(screen.getByRole("checkbox", { name: /ordine-456/ }));
    const button = screen.getByRole("button", { name: "Avvia consegna" });
    fireEvent.click(button);
    await waitFor(() => expect(api.deliveries).toHaveBeenCalledTimes(2));
    fireEvent.click(button);
    expect(api.startLoad).toHaveBeenCalledOnce();
    expect(api.startLoad).toHaveBeenCalledWith("roma", { orderIds: ["ordine-123"], requestId: expect.any(String), expectedVersion: "v1" });
    await act(async () => late.resolve(items));
    expect((screen.getByRole("checkbox", { name: /ordine-456/ }) as HTMLInputElement).checked).toBe(false);
  });

  it("shows the supplied login URL without fetching private deliveries when anonymous", async () => {
    const api = port();
    vi.mocked(api.session).mockResolvedValue({ actor: null, storeIds: [] });
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/rider-login" />);
    const login = await screen.findByRole("link", { name: /accedi|login/i });
    expect(login.getAttribute("href")).toBe("/auth/rider-login");
    expect(api.deliveries).not.toHaveBeenCalled();
    expect(screen.queryByText("Via Roma 1")).toBeNull();
  });

  it("explains missing rider membership and never supplies mock deliveries", async () => {
    const api = port();
    vi.mocked(api.session).mockResolvedValue({ actor: rider, storeIds: [] });
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    await screen.findByText(/non (?:è )?abilitat|accesso.*(?:negato|autorizzat)/i);
    expect(api.deliveries).not.toHaveBeenCalled();
    expect(screen.queryByText("Via Roma 1")).toBeNull();
  });

  it("confirms electronic collection on the displayed revision for an operator delivery", async () => {
    const api = port([{ ...delivery("out_for_delivery"), collectionRevision: 7 }]);
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    const button = await screen.findByRole("button", { name: /Pagamento elettronico esterno/ });
    expect(screen.getByRole("button", { name: /Completa consegna.*Contanti/ })).toBeDefined();
    fireEvent.click(button);
    await waitFor(() => expect(api.complete).toHaveBeenCalledWith("ordine-123", { method: "external", expectedRevision: 7 }));
  });

  it("announces loading and renders only the supplied actionable delivery details in Italian", async () => {
    const pending = deferred<RiderDelivery[]>();
    const api = port(); vi.mocked(api.deliveries).mockReturnValue(pending.promise);
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    await waitFor(() => expect(api.deliveries).toHaveBeenCalledOnce());
    expect(screen.getByRole("status").textContent).toMatch(/caricament/i);
    await act(async () => pending.resolve([delivery()]));
    for (const text of ["Sede Roma", "Via Roma 1", "Destinatario", "3331234567", "Citofono 3", "Margherita"]) {
      expect(screen.getAllByText(text, { exact: false }).length).toBeGreaterThan(0);
    }
    expect(screen.getByText(/12,00\s*€/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /avvia/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /completa/i })).toBeNull();
  });

  it("delegates dispatch once while pending and refreshes authoritative state afterwards", async () => {
    const api = port(); const pending = deferred<void>();
    vi.mocked(api.startLoad).mockReturnValue(pending.promise);
    vi.mocked(api.deliveries).mockResolvedValueOnce([delivery()]).mockResolvedValueOnce([delivery("out_for_delivery")]);
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    const start = await screen.findByRole("button", { name: /avvia/i });
    fireEvent.click(start); fireEvent.click(start);
    expect(api.startLoad).toHaveBeenCalledTimes(1);
    expect(api.startLoad).toHaveBeenCalledWith("roma", { expectedVersion: "v1", orderIds: ["ordine-123"], requestId: expect.any(String) });
    expect(api.complete).not.toHaveBeenCalled();
    expect(screen.getByText("Via Roma 1")).toBeTruthy();
    await act(async () => pending.resolve());
    await screen.findByRole("button", { name: /completa/i });
    expect(api.deliveries).toHaveBeenCalledTimes(2);
  });

  it("completes through the supplied port and trusts the subsequent list", async () => {
    const api = port([delivery("out_for_delivery")]);
    vi.mocked(api.deliveries).mockResolvedValueOnce([delivery("out_for_delivery")]).mockResolvedValueOnce([]);
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    fireEvent.click(await screen.findByRole("button", { name: /completa/i }));
    await waitFor(() => expect(api.complete).toHaveBeenCalledWith("ordine-123"));
    expect(api.complete).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText("Via Roma 1")).toBeNull());
    expect(api.deliveries).toHaveBeenCalledTimes(2);
  });

  it("submits a problem note and blocks completion after the server reports an open issue", async () => {
    const api = port([delivery("out_for_delivery")]);
    const issue = { ...delivery("out_for_delivery"), issue: { note: "Cliente assente", reportedAt: "2026-11-05T13:00:00.000Z" } };
    vi.mocked(api.deliveries).mockResolvedValueOnce([delivery("out_for_delivery")]).mockResolvedValueOnce([issue]);
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    const report = await screen.findByRole("button", { name: /segnala.*problema/i });
    // The form may be inline or opened by the action; both are valid public presentations.
    if (!screen.queryByRole("textbox")) fireEvent.click(report);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Cliente assente" } });
    const submit = screen.queryByRole("button", { name: /invia|conferma/i }) ?? screen.getByRole("button", { name: /segnala.*problema/i });
    fireEvent.click(submit);
    await waitFor(() => expect(api.reportFailure).toHaveBeenCalledWith("ordine-123", "Cliente assente"));
    expect(api.reportFailure).toHaveBeenCalledTimes(1);
    await screen.findByText("Cliente assente");
    expect(screen.queryByRole("button", { name: /completa/i })).toBeNull();
    expect(screen.getByText(/attesa|intervento.*ristorante/i)).toBeTruthy();
  });

  it("renders an existing open issue without exposing progress actions", async () => {
    const current = { ...delivery("out_for_delivery"), issue: { note: "Citofono guasto", reportedAt: "2026-11-05T13:00:00.000Z" } };
    const api = port([current]);
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    await screen.findByText("Citofono guasto");
    expect(screen.queryByRole("button", { name: /avvia|completa/i })).toBeNull();
    expect(api.startLoad).not.toHaveBeenCalled(); expect(api.complete).not.toHaveBeenCalled();
  });

  it("shows service errors and supports an explicit manual refresh", async () => {
    const api = port();
    vi.mocked(api.deliveries).mockRejectedValueOnce(new Error("Connessione interrotta")).mockResolvedValueOnce([delivery()]);
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    expect((await screen.findByText("Connessione interrotta")).textContent).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /aggiorna|riprova/i }));
    await screen.findByText("Via Roma 1");
    expect(api.deliveries).toHaveBeenCalledTimes(2);
  });

  it("refreshes on a signal and removes stale deliveries when the session is revoked", async () => {
    const api = port();
    vi.mocked(api.session).mockResolvedValueOnce({ actor: rider, storeIds: ["roma"] }).mockResolvedValue({ actor: null, storeIds: [] });
    vi.useFakeTimers();
    const view = render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    await act(async () => {});
    expect(screen.getByText("Via Roma 1")).toBeTruthy();
    await act(async () => { view.rerender(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" refreshVersion={1} />); });
    expect(screen.queryByText("Via Roma 1")).toBeNull();
    expect(screen.getByRole("link", { name: /accedi|login/i })).toBeTruthy();
    const fetched = vi.mocked(api.deliveries).mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(api.deliveries).toHaveBeenCalledTimes(fetched);
  });

  it("only requests position when at least two ready deliveries have usable coordinates and no issue", async () => {
    const gps = mockGeolocation();
    const invalid = waypoint("C", 181);
    const underway = { ...waypoint("D", 12.501), status: "out_for_delivery" as const };
    const problem = { ...b, issue: { note: "Cliente assente", reportedAt: "2026-11-05T13:00:00.000Z" } };
    const api = port([a, problem, invalid, underway]);
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);

    await screen.findByText("Tappa C");
    expect(gps.getCurrentPosition).not.toHaveBeenCalled();
    expect(renderedWaypoints()).toEqual(["Tappa D", "Tappa A", "Tappa C", "Tappa B"]);
  });

  it("uses the current promised windows to suggest the sequence without dispatching an order", async () => {
    mockGeolocation();
    const now = Date.now();
    const start = new Date(now - 20 * 60_000).toISOString();
    const end = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
    const near = { ...waypoint("A", 12.503), slotStartsAt: start, slotEndsAt: end(60) };
    const urgent = { ...waypoint("B", 12.535), slotStartsAt: start, slotEndsAt: end(15) };
    const api = port([near, urgent]);
    vi.mocked(api.deliveries).mockResolvedValueOnce([near, urgent]).mockResolvedValueOnce([
      { ...near, slotEndsAt: end(5) },
      { ...urgent, slotEndsAt: end(60) }
    ]);

    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    await screen.findByText("Tappa A");
    expect(renderedWaypoints()).toEqual(["Tappa B", "Tappa A"]);

    fireEvent.click(screen.getByRole("button", { name: /aggiorna/i }));
    await waitFor(() => expect(renderedWaypoints()).toEqual(["Tappa A", "Tappa B"]));
    expect(api.startLoad).not.toHaveBeenCalled();
    expect(api.complete).not.toHaveBeenCalled();
  });

  it("keeps deliveries usable during GPS lookup and retries from Aggiorna after an error", async () => {
    const gps = mockGeolocation();
    const api = port([a, b]);
    render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);

    await waitFor(() => expect(gps.getCurrentPosition).toHaveBeenCalledOnce());
    expect(renderedWaypoints()).toEqual(["Tappa B", "Tappa A"]);
    const dispatch = screen.getAllByRole("button", { name: /avvia/i });
    expect(dispatch).toHaveLength(1);
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    for (const button of dispatch) expect(button.hasAttribute("disabled")).toBe(false);

    await act(async () => gps.fail(0));
    await screen.findByText("Posizione non disponibile. Percorso calcolato dalla sede.");
    expect(renderedWaypoints()).toEqual(["Tappa B", "Tappa A"]);

    fireEvent.click(screen.getByRole("button", { name: /^Aggiorna$/ }));
    await waitFor(() => expect(gps.getCurrentPosition).toHaveBeenCalledTimes(2));
    await act(async () => gps.succeed(1, 12.5));
    expect(renderedWaypoints()).toEqual(["Tappa A", "Tappa B"]);
    expect(screen.queryByText("Posizione non disponibile. Percorso calcolato dalla sede.")).toBeNull();
  });

  it("recalculates the open list on assignment and does not apply GPS from a superseded list", async () => {
    const gps = mockGeolocation();
    const c = waypoint("C", 12.498);
    const api = port();
    vi.mocked(api.deliveries).mockResolvedValueOnce([a, b]).mockResolvedValueOnce([a, b, c]);
    const view = render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    await waitFor(() => expect(gps.getCurrentPosition).toHaveBeenCalledOnce());

    view.rerender(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" refreshVersion={1} />);
    await screen.findByText("Tappa C");
    expect(renderedWaypoints()).toEqual(["Tappa B", "Tappa A", "Tappa C"]);

    await act(async () => gps.succeed(0, 12.5));
    expect(renderedWaypoints()).toEqual(["Tappa B", "Tappa A", "Tappa C"]);

    await waitFor(() => expect(gps.getCurrentPosition).toHaveBeenCalledTimes(2));
    await act(async () => gps.succeed(1, 12.498));
    expect(renderedWaypoints()).toEqual(["Tappa C", "Tappa A", "Tappa B"]);
  });

  it("discards a pending GPS callback from a revoked session even when another rider has signed in", async () => {
    const gps = mockGeolocation();
    const d = waypoint("D", 12.499);
    const e = waypoint("E", 12.503);
    const api = port();
    vi.mocked(api.session)
      .mockResolvedValueOnce({ actor: rider, storeIds: ["roma"] })
      .mockResolvedValueOnce({ actor: null, storeIds: [] })
      .mockResolvedValueOnce({ actor: { id: "another", email: "another@example.test", name: "Altro rider" }, storeIds: ["roma"] });
    vi.mocked(api.deliveries).mockResolvedValueOnce([a, b]).mockResolvedValueOnce([d, e]);
    const view = render(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" />);
    await waitFor(() => expect(gps.getCurrentPosition).toHaveBeenCalledOnce());

    view.rerender(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" refreshVersion={1} />);
    await screen.findByRole("link", { name: /accedi|login/i });
    expect(screen.queryByText("Tappa A")).toBeNull();

    view.rerender(<RiderDeliveriesScreen api={api} loginUrl="/auth/login" refreshVersion={2} />);
    await screen.findByText("Tappa D");
    expect(renderedWaypoints()).toEqual(["Tappa E", "Tappa D"]);

    await act(async () => gps.succeed(0, 12.5));
    expect(renderedWaypoints()).toEqual(["Tappa E", "Tappa D"]);
  });
});
