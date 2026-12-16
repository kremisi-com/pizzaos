import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  defaultDeliveryPlanning, emptyPlanningDay, type IndividualStore, type OperationalBoardApi,
  type OperationalSetup, type UpdateScope, type UpdateSignal,
} from "@pizzaos/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IndividualOperationsShell } from "../composition/individual-operations-shell";
import { AdminToastProvider } from "../composition/admin-toast";
import { IndividualApiError } from "../composition/api/individual-api";

const { create, live } = vi.hoisted(() => ({
  create: vi.fn(),
  live: { notify: undefined as ((signals: UpdateSignal[]) => void) | undefined },
}));
vi.mock("../composition/api/individual-api", async importOriginal => ({
  ...await importOriginal<typeof import("../composition/api/individual-api")>(), createIndividualApi: create,
}));
vi.mock("../composition/use-pilot-updates", () => ({
  usePilotUpdates(scopes: UpdateScope[], notify: (signals: UpdateSignal[]) => void) {
    if (scopes.length) live.notify = notify;
    return "live";
  },
}));

function restaurant(id: string): IndividualStore {
  return { id, name: id, address: "Via Roma 10", latitude: 41.9, longitude: 12.5, acceptingOrders: false,
    ingredients: [], products: [], slots: [], deliveryBands: [] };
}

function operationalSetup(speed = 25): OperationalSetup {
  return { settings: {
    departments: [], defaultDepartmentId: null, categories: {}, products: {},
    precedence: ["pickup", "delivery"], riders: [], fallbackSpeedKmH: speed,
  }, categories: [], products: [], riders: [] };
}

function open(stores = ["roma", "napoli"], superadmin = false) {
  const setup = vi.fn<OperationalBoardApi["setup"]>(async () => operationalSetup());
  const saveSettings = vi.fn<OperationalBoardApi["saveSettings"]>();
  const api = {
    session: async () => ({ actor: { id: "staff", name: "Operatore", email: "staff@example.test" }, superadmin, storeIds: stores }),
    stores: async () => stores.map(restaurant), orders: async () => [], catalog: vi.fn(async (id: string) => restaurant(id)),
    setup, saveSettings, saveProfile: vi.fn(), board: vi.fn(),
  };
  create.mockReturnValue(api);
  render(<AdminToastProvider><IndividualOperationsShell /></AdminToastProvider>);
  return api;
}

const trigger = () => screen.findByRole("button", { name: "Onboarding" });
const guide = () => within(screen.getByRole("region", { name: /Onboarding/ }));
const go = (name: string) => fireEvent.click(guide().getByRole("button", { name }));
const enter = async () => {
  fireEvent.click(await trigger());
  go("Regole della bacheca");
};
const speed = () => screen.findByLabelText<HTMLInputElement>("Velocità di riserva (km/h)");

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/operazioni/profilo?onboarding=1");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  live.notify = undefined;
});

describe("Onboarding manuale nel Profilo operativo", () => {
  it("richiede un clic, mantiene il form esistente e non salva né carica la bacheca navigando", async () => {
    const api = open();
    const start = await trigger();
    const address = screen.getByLabelText<HTMLInputElement>("Indirizzo della sede");
    fireEvent.change(address, { target: { value: "Via Napoli 30" } });
    expect(screen.queryByRole("region", { name: /Onboarding/ })).toBeNull();
    fireEvent.click(start);
    expect(document.activeElement).toBe(guide().getByRole("heading"));
    for (const name of ["Identità e contatti", "Orari di servizio", "Zone di consegna"]) {
      go(name);
      expect(document.activeElement).toBe(screen.getByRole("group", { name }));
    }
    expect(api.setup).not.toHaveBeenCalled();
    expect(screen.queryByRole("button",{name:"Apri Menu"})).toBeNull();
    fireEvent.click(screen.getByRole("checkbox",{name:"Vendi panini?"}));
    expect(screen.getByRole("button",{name:"Apri Menu"})).toBeTruthy();
    expect(screen.queryByRole("checkbox",{name:"I panini occupano un posto nel forno"})).toBeNull();
    go("Chiudi");
    expect(document.activeElement).toBe(await trigger());
    await enter();
    await speed();
    expect(api.setup).toHaveBeenCalledWith("roma");
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    go("Profilo");
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Indirizzo della sede")).toBe(address);
    expect(address.value).toBe("Via Napoli 30");
    expect(api.board).not.toHaveBeenCalled();
    expect(api.saveProfile).not.toHaveBeenCalled();
    expect(api.saveSettings).not.toHaveBeenCalled();
  });

  it("non compare senza sede e durante la creazione", async () => {
    open([], true);
    fireEvent.click(await screen.findByRole("button", { name: "Nuova sede" }));
    expect(await screen.findByRole("heading", { name: "Crea una sede" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Onboarding" })).toBeNull();
  });

  it("protegge le regole non salvate e isola il percorso al cambio sede", async () => {
    const api = open();
    await enter();
    const field = await speed();
    fireEvent.change(field, { target: { value: "32" } });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    go("Chiudi");
    expect(confirm).toHaveBeenCalledOnce();
    expect((await speed()).value).toBe("32");
    fireEvent.change(screen.getByLabelText("Negozio Attivo"), { target: { value: "napoli" } });
    expect(confirm).toHaveBeenCalledTimes(2);
    expect((await speed()).value).toBe("32");
    confirm.mockReturnValue(true);
    fireEvent.change(screen.getByLabelText("Negozio Attivo"), { target: { value: "napoli" } });
    await trigger();
    expect(screen.queryByRole("region", { name: /Onboarding/ })).toBeNull();
    await enter();
    expect((await speed()).value).toBe("25");
    expect(api.setup).toHaveBeenLastCalledWith("napoli");
    expect(api.saveSettings).not.toHaveBeenCalled();
  });

  it("recupera un errore di lettura e riconcilia la risposta persa solo dopo Salva regole", async () => {
    const api = open();
    api.setup.mockRejectedValueOnce(new Error("Lettura non riuscita"));
    await enter();
    fireEvent.click(await screen.findByRole("button", { name: "Riprova" }));
    fireEvent.change(await speed(), { target: { value: "30" } });
    expect(api.saveSettings).not.toHaveBeenCalled();
    api.saveSettings.mockRejectedValueOnce(new IndividualApiError("transport", "Connessione interrotta", 0, true));
    api.setup.mockResolvedValue(operationalSetup(30));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Salva regole" })); });
    expect(await screen.findByText("Configurazione salvata.")).toBeTruthy();
    expect(api.saveSettings).toHaveBeenCalledOnce();
    expect(api.saveSettings).toHaveBeenCalledWith("roma", { fallbackSpeedKmH: { expected: 25, value: 30 } });
    expect(api.setup).toHaveBeenCalledTimes(3);
    go("Chiudi");
    expect(confirm).not.toHaveBeenCalled();
    expect(await trigger()).toBe(document.activeElement);
  });

  it("mantiene la bozza se un secondo operatore modifica le regole fra conferma e rilettura", async () => {
    const api = open();
    await enter();
    fireEvent.change(await speed(), { target: { value: "30" } });
    api.saveSettings.mockResolvedValueOnce(operationalSetup(30));
    api.setup.mockResolvedValue(operationalSetup(28));
    fireEvent.click(screen.getByRole("button", { name: "Salva regole" }));
    await within(screen.getByLabelText("Notifiche")).findByText(/Le regole sono cambiate/);
    expect(screen.queryByText("Configurazione salvata.")).toBeNull();
    expect((await speed()).value).toBe("30");
  });

  it("una nuova lettura delle regole non sovrascrive una modifica in conflitto", async () => {
    const api = open();
    await enter();
    fireEvent.change(await speed(), { target: { value: "27" } });
    api.setup.mockResolvedValue(operationalSetup(29));
    act(() => live.notify?.([]));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/regole sono cambiate/));
    expect((await speed()).value).toBe("27");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Salva regole" }).disabled).toBe(true);
    expect(api.saveSettings).not.toHaveBeenCalled();
  });

  it("mostra l’errore di salvataggio nelle notifiche mantenendo la bozza delle Regole", async () => {
    const api = open();
    api.saveSettings.mockRejectedValueOnce(new IndividualApiError("invalid_input", "Verifica le regole.", 400));
    await enter();
    fireEvent.change(await speed(), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva regole" }));
    expect(await within(screen.getByLabelText("Notifiche")).findByText("Verifica le regole.")).toBeTruthy();
    expect((await speed()).value).toBe("30");
  });

  it("una conferma tardiva non aggiorna l’editor né le notifiche della sede successiva", async () => {
    const api = open();
    let finish!: (result: OperationalSetup) => void;
    const saving = new Promise<OperationalSetup>(resolve => { finish = resolve; });
    api.saveSettings.mockReturnValueOnce(saving);
    await enter();
    fireEvent.change(await speed(), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Salva regole" }));
    expect(api.saveSettings).toHaveBeenCalledOnce();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.change(screen.getByLabelText("Negozio Attivo"), { target: { value: "napoli" } });
    await enter();
    expect((await speed()).value).toBe("25");
    await act(async () => { finish(operationalSetup(30)); await saving; });
    expect(api.setup.mock.calls).toEqual([["roma"], ["napoli"]]);
    expect(screen.queryByText("Configurazione salvata.")).toBeNull();
    expect((await speed()).value).toBe("25");
  });

  it("distingue il turno settimanale dalla singola serata senza riscrivere il motore già attivo", async () => {
    const api = open();
    const initial = operationalSetup();
    const week = Array.from({ length: 7 }, emptyPlanningDay);
    const shift = { riderId: "r", from: 1080, until: 1320 };
    week[0].shifts.push(shift);
    initial.riders = [{ id: "r", name: "Rider A" }];
    initial.settings = {
      ...initial.settings, planning: { ...defaultDeliveryPlanning(), enabled: true }, week, exceptions: {},
      departments: [{ id: "oven", name: "Forno", capacityGroup: "oven", minutes: 5, batchSize: 6 }],
      defaultDepartmentId: "oven", riders: [{ riderId: "r", vehicle: "bike" }],
    };
    api.setup.mockResolvedValue(initial);
    api.saveSettings.mockRejectedValueOnce(new IndividualApiError("invalid_input", "Verifica le regole.", 400));
    await enter();
    expect((await screen.findByRole<HTMLInputElement>("checkbox", { name: "Pianificazione di cucina e consegne" })).checked).toBe(true);
    fireEvent.change(screen.getByLabelText("Inizio turno"), { target: { value: "18:30" } });
    fireEvent.change(screen.getByLabelText("Solo per la data"), { target: { value: "2030-01-07" } });
    fireEvent.change(screen.getByLabelText("Fine turno"), { target: { value: "21:30" } });
    expect(api.saveSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Salva regole" }));
    await screen.findByText("Verifica le regole.");
    const monday = { ...emptyPlanningDay(), shifts: [{ ...shift, from: 1110 }] };
    expect(api.saveSettings).toHaveBeenCalledWith("roma", {
      week: { expected: week, value: [monday, ...week.slice(1)] },
      exceptions: { expected: {}, value: { "2030-01-07": { ...monday, shifts: [{ ...shift, from: 1110, until: 1290 }] } } },
    });
    expect(screen.getByLabelText<HTMLInputElement>("Fine turno").value).toBe("21:30");
  });
});
