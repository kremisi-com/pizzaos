// Independent acceptance tests derived from REQUIREMENTS.md and CONTRACT_DESIGN.md.
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import type { IndividualStore } from "@pizzaos/domain";
import { OrderSlotSelect } from "../features/individual-ordering/components/order-slot-select";

const store: IndividualStore = {
  id: "roma", name: "Roma", latitude: 41, longitude: 12, acceptingOrders: true,
  products: [], ingredients: [], deliveryBands: [], timeZone: "Europe/Rome",
  slots: [
    { id: "b", startsAt: "2026-12-02T11:30:00Z", endsAt: "2026-12-02T12:00:00Z", capacity: 4 },
    { id: "a", startsAt: "2026-12-02T11:00:00Z", endsAt: "2026-12-02T11:30:00Z", capacity: 4 },
    { id: "c", startsAt: "2026-12-02T12:00:00Z", endsAt: "2026-12-02T12:30:00Z", capacity: 0 },
    { id: "d", startsAt: "2026-12-02T12:30:00Z", endsAt: "2026-12-02T13:00:00Z", capacity: 4 },
    { id: "gap", startsAt: "2026-12-02T17:00:00Z", endsAt: "2026-12-02T17:30:00Z", capacity: 4 },
    { id: "tomorrow", startsAt: "2026-12-03T11:00:00Z", endsAt: "2026-12-03T11:30:00Z", capacity: 4 },
    { id: "ended", startsAt: "2026-12-02T08:00:00Z", endsAt: "2026-12-02T08:30:00Z", capacity: 4 },
  ],
};

function renderPicker(configuration = store) {
  const changed = vi.fn();
  function Controlled() {
    const [value, setValue] = useState<string | null>(null);
    const [second, setSecond] = useState<string | undefined>();
    return <OrderSlotSelect store={configuration} detailed value={value} flexibleSlotId={second} onChange={(next, flexible) => {
      changed(next, flexible); setValue(next); setSecond(flexible);
    }} />;
  }
  renderDom(<Controlled />);
  const chooseMode = (name: string) => {
    const option = domScreen.getByRole<HTMLOptionElement>("option", { name });
    domFireEvent.change(domScreen.getByLabelText("Quando?"), { target: { value: option.value } });
  };
  return { changed, chooseMode };
}

describe("checkout dettagliato: data e finestre", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-02T09:00:00Z")); });
  afterEach(() => { cleanupDom(); vi.useRealTimers(); });

  it("mostra lo sconto di sede e seleziona la promessa flessibile proposta dal servizio",()=>{
    const change=vi.fn();
    const wide={...store.slots[0]!,id:"wide",startsAt:"2026-12-02T11:00:00Z",endsAt:"2026-12-02T12:00:00Z"};
    renderDom(<OrderSlotSelect store={{...store,plannedWindows:{discount:7,flexible:[wide]}}}
      detailed value="" flexibleSlotId="" advice={{available:["wide"],suggested:["wide"]}} onChange={change}/>);
    expect(domScreen.getByRole("option",{name:"Orario flessibile - 7% sconto"})).toBeTruthy();
    domFireEvent.click(domScreen.getByRole("radio",{name:/12:00.*13:00.*Consigliata/}));
    expect(change).toHaveBeenCalledWith("wide","wide");
    expect(domScreen.getByRole<HTMLOptionElement>("option", { name: "Appena possibile" }).disabled).toBe(true);
  });

  it.each([
    { value: null, flexibleSlotId: undefined },
    { value: "", flexibleSlotId: undefined },
    { value: "", flexibleSlotId: "" },
  ])("attende il catalogo prima di segnalare fasce assenti: %j", selection => {
    function LoadingPicker() {
      const [catalog, setCatalog] = useState<IndividualStore | null>(null);
      return <>
        <button onClick={() => setCatalog(store)}>Carica disponibilità</button>
        <button onClick={() => setCatalog({ ...store, slots: [] })}>Carica senza fasce</button>
        <OrderSlotSelect store={catalog} detailed {...selection} onChange={vi.fn()} />
      </>;
    }
    renderDom(<LoadingPicker />);
    expect(domScreen.queryByText(/Non ci sono fasce disponibili/)).toBeNull();
    expect(domScreen.queryByText(/Prima fascia disponibile:/)).toBeNull();
    expect(domScreen.getByLabelText("Quando?").hasAttribute("aria-describedby")).toBe(false);
    domFireEvent.click(domScreen.getByRole("button", { name: "Carica disponibilità" }));
    expect(domScreen.queryByText(/Non ci sono fasce disponibili/)).toBeNull();
    if (selection.value === null) expect(domScreen.getByText(/Prima fascia disponibile:/)).toBeTruthy();
    else expect(domScreen.getAllByRole("radio").length).toBeGreaterThan(0);
    domFireEvent.click(domScreen.getByRole("button", { name: "Carica senza fasce" }));
    expect(domScreen.getByText(/Non ci sono fasce disponibili/)).toBeTruthy();
  });

  it("entra nella scelta singola incompleta, ordina le finestre locali e non seleziona arbitrariamente", () => {
    const { chooseMode, changed } = renderPicker();
    chooseMode("Scegli orario");
    expect(changed).toHaveBeenLastCalledWith("", undefined);
    expect(domScreen.getByText(/Oggi, 2 dicembre/i)).toBeTruthy();
    const radios = domScreen.getAllByRole<HTMLInputElement>("radio");
    expect(radios).toHaveLength(5);
    expect(radios.every(radio => !radio.checked)).toBe(true);
    expect(radios[0]!.getAttribute("aria-label") ?? radios[0]!.closest("label")?.textContent).toMatch(/12:00.*12:30/);
    expect(domScreen.getByRole<HTMLInputElement>("radio", { name: /13:00.*13:30/ }).disabled).toBe(true);
    domFireEvent.click(domScreen.getByRole("radio", { name: /12:00.*12:30/ }));
    expect(changed).toHaveBeenLastCalledWith("a", undefined);
  });

  it("il dialog cambia giorno e azzera solo la scelta, Escape conserva data e focus", () => {
    const { chooseMode, changed } = renderPicker(); chooseMode("Scegli orario");
    domFireEvent.click(domScreen.getByRole("radio", { name: /12:00.*12:30/ }));
    const trigger = domScreen.getByRole("button", { name: "Cambia data" });
    trigger.focus(); domFireEvent.click(trigger);
    expect(domScreen.getByRole("dialog", { name: "Cambia data" })).toBeTruthy();
    domFireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(domScreen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(changed).toHaveBeenLastCalledWith("a", undefined);
    domFireEvent.click(trigger);
    domFireEvent.click(domScreen.getByRole("button", { name: /Domani, 3 dicembre/i }));
    expect(domScreen.queryByRole("dialog")).toBeNull();
    expect(domScreen.getAllByRole("radio")).toHaveLength(1);
    expect(changed).toHaveBeenLastCalledWith("", undefined);
  });

  it("le coppie flessibili non si sovrappongono e non attraversano pause", () => {
    const { chooseMode, changed } = renderPicker(); chooseMode("Orario flessibile - 3% sconto");
    expect(changed).toHaveBeenLastCalledWith("", "");
    const radios = domScreen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
    domFireEvent.click(domScreen.getByRole("radio", { name: /12:00.*13:00/ }));
    expect(changed).toHaveBeenLastCalledWith("a", "b");
    expect(domScreen.queryByRole("radio", { name: /12:30.*13:30/ })).toBeNull();
    expect(domScreen.queryByRole("radio", { name: /14:00.*18:30/ })).toBeNull();
    chooseMode("Appena possibile");
    expect(changed).toHaveBeenLastCalledWith(null, undefined);
  });

  it("conserva la modalità flessibile cambiando data e confina il focus nel dialog", () => {
    const { chooseMode, changed } = renderPicker(); chooseMode("Orario flessibile - 3% sconto");
    domFireEvent.click(domScreen.getByRole("radio", { name: /12:00.*13:00/ }));
    domFireEvent.click(domScreen.getByRole("button", { name: "Cambia data" }));
    const dialog = domScreen.getByRole("dialog", { name: "Cambia data" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>("button:not([disabled])"));
    const first = buttons[0]!; const last = buttons[buttons.length - 1]!;
    last.focus(); domFireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    first.focus(); domFireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
    domFireEvent.click(domScreen.getByRole("button", { name: /Domani, 3 dicembre/i }));
    expect(changed).toHaveBeenLastCalledWith("", "");
    expect(domScreen.getByRole<HTMLOptionElement>("option", { name: "Orario flessibile - 3% sconto" }).selected).toBe(true);
    expect(domScreen.queryAllByRole("radio")).toHaveLength(0);
  });

  it("una coppia con la prima piena resta selezionabile finché la seconda ha capacità", () => {
    const configuration = { ...store, slots: store.slots.map(slot => ({ ...slot, capacity: slot.id === "a" ? 0 : slot.capacity })) };
    const { chooseMode, changed } = renderPicker(configuration); chooseMode("Orario flessibile - 3% sconto");
    const radio = domScreen.getByRole<HTMLInputElement>("radio", { name: /12:00.*13:00/ });
    expect(radio.disabled).toBe(false);
    domFireEvent.click(radio);
    expect(changed).toHaveBeenLastCalledWith("a", "b");
  });

  it("una coppia è disabilitata quando entrambe le finestre sono complete", () => {
    const configuration = { ...store, slots: store.slots.map(slot => ({ ...slot, capacity: ["a", "b"].includes(slot.id) ? 0 : slot.capacity })) };
    const { chooseMode } = renderPicker(configuration); chooseMode("Orario flessibile - 3% sconto");
    expect(domScreen.getByRole<HTMLInputElement>("radio", { name: /12:00.*13:00/ }).disabled).toBe(true);
  });

  it.each([undefined, "2026-12-02T11:30:00Z", "2026-12-02T11:15:00Z"])("non propone coppie con fine seconda finestra assente o non positiva %s", endsAt => {
    const configuration = { ...store, slots: store.slots.filter(slot => ["a", "b"].includes(slot.id)).map(slot => slot.id === "b" ? { ...slot, endsAt } : slot) };
    const { chooseMode } = renderPicker(configuration); chooseMode("Orario flessibile - 3% sconto");
    expect(domScreen.queryAllByRole("radio")).toHaveLength(0);
  });
});
