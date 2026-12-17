import { describe, expect, it } from "vitest";
import { collectDemand, offset, predictService, type DemandBucket } from "./weekly-demand";
import { weeklyReport } from "./weekly-publication";

const target = { storeId: "a", localDate: "2026-12-12", meal: "dinner" as const, capacity: 12,
  issuedAt: "2026-12-11T03:30:00Z", horizonDays: 1 };
const bucket = (weeks: number, orders = 10): DemandBucket => ({
  date: offset(target.localDate, -weeks * 7), minute: 1140, mode: "delivery", source: "native", orders,
  pizzas: orders, ovenUnits: orders, departments: { "department:oven": orders }, estimated: 0
});
const forecast = (rows: DemandBucket[], horizonDays = 1) =>
  predictService(collectDemand(rows, 960), { ...target, horizonDays }, [{ id: "oven", name: "Forno" }]);
const four = [1,2,3,4].map(week => bucket(week));

describe("stime per sede, orizzonte e servizio", () => {
  it("mantiene il minimo prenotato e non deduce un rischio basso da ordini incompleti", () => {
    const past = [1,2,3,4].map(week => bucket(week, 3));
    const legacy = { ...bucket(0, 1), pizzas: null, ovenUnits: null, departments: null };
    for (const future of [[bucket(0, 12), legacy], [legacy, bucket(0, 12)]]) {
      const forecast = predictService(collectDemand([...past,...future], 960), { ...target, capacity: 10 },
        [{ id: "oven", name: "Forno" }]);
      expect(forecast).toMatchObject({ risk: "high", ovenUnits: { booked: 12, expected: 12, bookedIncomplete: true },
        pizzas: { booked: 12 }, departments: [{ load: { booked: 12, bookedIncomplete: true } }] });
    }
    expect(forecast([...past, legacy]).risk).toBe("unknown");
    const incomplete = forecast([...past, { ...legacy, date: past[0].date }]);
    expect(incomplete.ovenUnits).toMatchObject({ samples: 3, expected: null });
    expect(incomplete.orders.samples).toBe(4);
  });

  it("una prenotazione è un minimo e non un'aggiunta, anche nelle prove di carico", () => {
    const day = forecast([...four, bucket(0,8), bucket(-1,200)]);
    expect(day).toMatchObject({ risk: "watch", orders: { expected: 10, booked: 8, plus20: 12, plus40: 14 },
      pizzas: { expected: 10 }, deliveries: { expected: 10 }, pickups: { expected: 0 },
      departments: [{ id: "oven", load: { booked: 8, expected: 10 } }] });
    expect(forecast([...four, bucket(0,13)])).toMatchObject({ risk: "high", orders: { expected: 13, lower: 13 } });
  });

  it("non considera il giorno di emissione concluso e confronta i modelli solo su origini antecedenti", () => {
    expect(forecast(four, 7).orders).toMatchObject({ expected: null, samples: 3 });
    const trend = Array.from({ length: 14 }, (_, n) => bucket(n+1, 100-n));
    expect(forecast(trend).orders).toMatchObject({ method: "previous", expected: 100, mae: 1, previousMae: 1, evaluated: 8 });
    expect(forecast(trend, 7).orders).toMatchObject({ method: "previous", expected: 99, mae: 2, evaluated: 8 });
  });

  it("sostituisce XMenu per servizio senza duplicati e lascia assente il dettaglio incompleto", () => {
    const external = four.map(row => ({ ...row, source: "xmenu" as const, pizzas: null, ovenUnits: null,
      departments: null, estimated: 2 }));
    const mixed = forecast([...external, bucket(1), { ...bucket(2, 200), minute: 720 }]);
    expect(mixed).toMatchObject({ source: "mixed", estimatedTimeOrders: 6, risk: "unknown",
      orders: { samples: 4, expected: 10 }, pizzas: { samples: 1, expected: null },
      departments: [{ load: { samples: 1, expected: null } }] });
    expect(forecast([...external,...four]).source).toBe("native");
    expect(forecast([]).orders).toMatchObject({ expected: null, samples: 0 });
  });

  it("confronta il consuntivo con l'emissione congelata solo a parità di separazione dei servizi", () => {
    const day = forecast(four);
    const original = { version: "meal.v1", days: [day], actuals: [], split: 960 };
    const actual = { localDate: target.localDate, meal: target.meal, actualOrders: 21, actualPizzas: 42 };
    const recent = { version: "meal.v1", days: [], actuals: [actual], split: 960 };
    const rows = [{target_date:"2026-12-14", weekly:recent},{target_date:target.localDate,weekly:original}];
    expect(weeklyReport(rows, "2026-12-14").forecastResults).toEqual([{ ...actual, storeId: "a",
      horizonDays: 1, expectedOrders: 10, expectedPizzas: 10 }]);
    recent.split = 900;
    expect(weeklyReport(rows, "2026-12-14").forecastResults).toEqual([]);
  });
});
