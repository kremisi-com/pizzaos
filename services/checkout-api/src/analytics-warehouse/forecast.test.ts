import { describe, expect, it } from "vitest";
import { forecastOrders, comparableSlot } from "./forecast";

describe("forecast di comande", () => {
  it("distingue uno zero osservato da uno storico insufficiente", () => {
    expect(forecastOrders([0, 0, 0])).toEqual({ expected: null, lower: null, upper: null });
    expect(forecastOrders([0, 0, 0, 0])).toEqual({ expected: 0, lower: 0, upper: 0 });
  });
  it("salva mediana e intervallo empirico da settimane comparabili", () => {
    expect(forecastOrders([6, 0, 10, 4])).toEqual({ expected: 5, lower: 0, upper: 10 });
  });
  it("confronta lo stesso orario locale sui due lati del cambio d'ora", () => {
    const zone = "Europe/Rome";
    expect(comparableSlot("2026-03-22", Date.parse("2026-03-22T17:00:00Z"), Date.parse("2026-03-22T18:00:00Z"), zone))
      .toBe(comparableSlot("2026-03-29", Date.parse("2026-03-29T16:00:00Z"), Date.parse("2026-03-29T17:00:00Z"), zone));
    expect(comparableSlot("2026-03-29", Date.parse("2026-03-29T16:00:00Z"), Date.parse("2026-03-29T17:30:00Z"), zone))
      .not.toBe(comparableSlot("2026-03-22", Date.parse("2026-03-22T17:00:00Z"), Date.parse("2026-03-22T18:00:00Z"), zone));
  });
});
