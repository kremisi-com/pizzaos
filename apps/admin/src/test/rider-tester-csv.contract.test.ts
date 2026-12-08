import { describe, expect, it } from "vitest";
import { parseOrdersCsv } from "@/features/rider-path-tester/orders-csv";
import { coordinates, initialSimulation, simulate, timeWindow } from "@/features/rider-path-tester/simulation";

const header = "id;latitudine;longitudine;inizio_fascia;fine_fascia";
const firstOrder = "X;45,61;8,85;19:00;19:30";

describe("contratto del CSV degli ordini rider", () => {
  it("mantiene l'ordine del file, gli identificativi e le fasce anche quando si sovrappongono", () => {
    expect(parseOrdersCsv([header, firstOrder, "Y;45,62;8,86;19:00;19:30"].join("\n"))).toEqual([
      { id: "X", point: { latitude: 45.61, longitude: 8.85 }, starts: 1140, ends: 1170 },
      { id: "Y", point: { latitude: 45.62, longitude: 8.86 }, starts: 1140, ends: 1170 },
    ]);
  });

  it("legge BOM, righe vuote, intestazioni riordinate e celle tra virgolette", () => {
    const csv = [
      "\uFEFFfine_fascia,descrizione,id,ricevuto_alle,longitudine,inizio_fascia,latitudine",
      "",
      '24:00,"Citofono ""Rossi"", scala A","Ordine è 2",18:45,"8,85",23:30,"45,61"',
      "",
    ].join("\r\n");

    expect(parseOrdersCsv(csv)).toEqual([
      {
        id: "Ordine è 2",
        point: { latitude: 45.61, longitude: 8.85 },
        starts: 1410,
        ends: 1440,
        receivedAt: 1125,
      },
    ]);
  });

  it.each(["", "\uFEFF\r\n\r\n", header, "id;latitudine;longitudine;inizio_fascia"])(
    "rifiuta un file vuoto o senza le intestazioni obbligatorie (%j)",
    (csv) => {
      expect(() => parseOrdersCsv(csv)).toThrow();
    },
  );

  it.each([
    ["latitudine fuori intervallo", "Y;95;8,85;19:00;19:30"],
    ["longitudine fuori intervallo", "Y;45,61;185;19:00;19:30"],
    ["coordinate non numeriche", "Y;Milano;8,85;19:00;19:30"],
    ["orario di inizio irregolare", "Y;45,61;8,85;19:70;20:30"],
    ["orario di inizio oltre il giorno", "Y;45,61;8,85;24:00;24:00"],
    ["orario di fine oltre il giorno", "Y;45,61;8,85;23:30;24:01"],
    ["fascia che termina prima di iniziare", "Y;45,61;8,85;19:30;19:00"],
    ["ID duplicato", "X;45,62;8,86;19:30;20:00"],
    ["numero di colonne irregolare", "Y;45,61;8,85;19:00"],
    ["cella tra virgolette non chiusa", '"Y;45,61;8,85;19:00;19:30'],
  ])("indica la riga dei dati non validi (%s)", (_reason, invalidRow) => {
    const csv = [header, firstOrder, invalidRow].join("\n");

    expect(() => parseOrdersCsv(csv)).toThrow(/riga\s+3\b/i);
  });

  it("rifiuta un orario di ricezione non valido", () => {
    const csv = [`${header};ricevuto_alle`, `${firstOrder};25:00`].join("\n");

    expect(() => parseOrdersCsv(csv)).toThrow(/riga\s+2\b/i);
  });
});

describe("contratto della sostituzione delle tappe rider", () => {
  it("sostituisce in blocco le tappe, mantenendo impostazioni e fasce importate", () => {
    const example = initialSimulation();
    const settings = {
      now: 1135,
      position: example.scenario.position,
      store: example.scenario.store,
      gps: example.scenario.gps,
      speed: "23",
      delivery: "5",
      pickup: "4",
      slotMinutes: 45,
    };
    const initial = { ...example, scenario: { ...example.scenario, ...settings } };
    const originalIds = initial.scenario.stops.map((stop) => stop.id);
    const orders = parseOrdersCsv([
      `${header};ricevuto_alle`,
      "Importato A;45,61;8,85;19:00;19:30;18:29",
      "Importato B;45,62;8,86;19:15;20:25;18:35",
    ].join("\n"));

    const result = simulate(initial, { type: "import-orders", orders });

    expect(result.scenario).toMatchObject(settings);
    expect(result.scenario.stops.map((stop) => ({
      id: stop.id,
      point: coordinates(stop.point),
      window: timeWindow(stop, result.scenario.slotMinutes),
      state: stop.state,
      receivedAt: stop.receivedAt,
    }))).toEqual([
      {
        id: "Importato A",
        point: { latitude: 45.61, longitude: 8.85 },
        window: { starts: 1140, ends: 1170 },
        state: "pending",
        receivedAt: 1109,
      },
      {
        id: "Importato B",
        point: { latitude: 45.62, longitude: 8.86 },
        window: { starts: 1155, ends: 1225 },
        state: "pending",
        receivedAt: 1115,
      },
    ]);
    expect(initial.scenario.stops.map((stop) => stop.id)).toEqual(originalIds);
    expect(result.events).not.toEqual(initial.events);
  });

  it("ricalcola il giro usando le nuove tappe", () => {
    const initial = initialSimulation();
    const store = coordinates(initial.scenario.store);

    if (!store) throw new Error("Lo scenario iniziale non contiene una pizzeria valida");

    const orderId = "Tappa vicino alla pizzeria";
    const orders = parseOrdersCsv([
      header,
      `${orderId};${store.latitude + 0.0005};${store.longitude};00:00;24:00`,
    ].join("\n"));
    const result = simulate(initial, { type: "import-orders", orders });
    const routeIds = result.comparison?.suggested.legs.flatMap((leg) => leg.ids);

    expect(routeIds).toContain(orderId);
    expect(new Set(routeIds)).toEqual(new Set([orderId]));
  });

  it("applica gli orari CSV al giorno simulato corrente", () => {
    const initial = simulate(initialSimulation(), { type: "change", patch: { now: 2 * 1440 + 1120 }, message: "Ora simulata" });
    const orders = parseOrdersCsv([`${header};ricevuto_alle`, `${firstOrder};18:29`].join("\n"));
    const result = simulate(initial, { type: "import-orders", orders });
    const [order] = result.scenario.stops;

    expect(result.scenario.now).toBe(initial.scenario.now);
    expect(order?.receivedAt).toBe(2 * 1440 + 1109);
    expect(order && timeWindow(order, result.scenario.slotMinutes)).toEqual({ starts: 4020, ends: 4050 });
  });

  it("genera nuovi ID distinti anche quando un ID importato coincide con il prossimo ID del tester", () => {
    const initial = initialSimulation();
    const added = simulate(initial, { type: "add" });
    const initialIds = new Set(initial.scenario.stops.map((stop) => stop.id));
    const nextStop = added.scenario.stops.find((stop) => !initialIds.has(stop.id));

    if (!nextStop) throw new Error("Il tester non ha aggiunto una tappa allo scenario iniziale");

    const orders = parseOrdersCsv([
      header,
      `"${nextStop.id.replaceAll('"', '""')}";45,61;8,85;19:00;19:30`,
    ].join("\n"));
    const imported = simulate(initial, { type: "import-orders", orders });
    const firstAddition = simulate(imported, { type: "add" });
    const secondAddition = simulate(firstAddition, { type: "add" });
    const ids = secondAddition.scenario.stops.map((stop) => stop.id);

    expect(ids).toHaveLength(3);
    expect(ids).toContain(nextStop.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("ripristina le tappe, le posizioni e le impostazioni dello scenario di esempio", () => {
    const initial = initialSimulation();
    const orders = parseOrdersCsv([header, firstOrder].join("\n"));
    const imported = simulate(initial, { type: "import-orders", orders });

    expect(simulate(imported, { type: "reset" }).scenario).toEqual(initial.scenario);
  });
});
