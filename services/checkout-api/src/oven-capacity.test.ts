// @vitest-environment node
import { describe, it, expect } from "vitest";
import { type ServiceCalendar } from "@pizzaos/domain";
import { allocate, ovenCycles } from "./oven-capacity";
import { servicesSchema } from "./service-hours";

const date = "2026-12-16";
const config: ServiceCalendar = {
  week: Array.from({ length: 7 }, () => ({ kitchen: [{ from: 1140, until: 1200 }], pickup: [], delivery: [] })),
  exceptions: {},
  ovens: [{ id: "a", size: 6, cycle: 5 }],
  interval: 15,
  deliveryLead: 15,
  reserve: 0,
  age: 25,
};
describe("posti forno per ciclo", () => {
  it("completa anche un ciclo più breve a fine apertura",()=>{
    const day={kitchen:[{from:1140,until:1144}],pickup:[],delivery:[],
      changes:[{from:1141,until:1144,ovens:[{id:"a",size:2,cycle:3,active:true}]}]};
    expect(ovenCycles({...config,exceptions:{[date]:day}},date)).toMatchObject([{start:1141,end:1144,free:2}]);
  });
  it("25 pizze richiedono cinque cicli, nessuna prenotazione parziale se ne manca uno", () => {
    const rows = ovenCycles(config, date);
    expect(allocate(rows, config, 1200, 1200, 25, 1176)).toBe(false);
    expect(allocate(rows, config, 1200, 1200, 25, 1175)).toBe(true);
    expect(allocate(rows, config, 1200, 1200, 1, 1175)).toBe(false);
  });
  it("controlla la prima sfornata fino alla fine della consegna", () => {
    const rows = ovenCycles(config, date);
    expect(allocate(rows, config, 1185, 1215, 1, 1100)).toBe(false);
    expect(allocate(rows, config, 1185, 1215, 0, 1100)).toBe(true);
  });
  it("somma forni e cicli indivisibili, consuma prima la riserva", () => {
    const cal = { ...config, reserve: 25, ovens: [...config.ovens, { id: "b", size: 2, cycle: 7 }] };
    const rows = ovenCycles(cal, date);
    expect(rows.reduce((n, r) => n + r.free, 0)).toBe(66);
    expect(allocate(rows, cal, 1200, 1200, 2, 1140, true)).toBe(true);
    expect(rows.reduce((n, r) => n + r.free, 0)).toBe(66);
  });
  it("una deroga datata spegne un solo forno senza spezzare i cicli degli altri", () => {
    const normal = { ...config.week[0]!, changes: [{ from: 1140, until: 1200, reserve: 100, ovens: [] }] };
    const special = {
      ...normal,
      changes: [
        { from: 1147, until: 1158, reserve: 50, ovens: [{ id: "a", size: 6, cycle: 5, active: false }] },
        { from: 1158, until: 1170, ovens: [{ id: "a", size: 8, cycle: 6, active: true }] },
      ],
    };
    const cal = {
      ...config,
      week: Array(7).fill(normal),
      ovens: [...config.ovens, { id: "b", size: 4, cycle: 10 }],
      exceptions: { [date]: special },
    };
    expect(servicesSchema.safeParse(cal).success).toBe(true);
    const rows = ovenCycles(cal, date);
    expect(rows.filter((c) => c.oven === "b")).toHaveLength(6);
    expect(rows.find((c) => c.oven === "b" && c.end === 1160)?.free).toBe(2);
    expect(rows.filter((c) => c.oven === "a" && c.end <= 1170).map((c) => c.free)).toEqual([8, 8, 6]);
    expect(ovenCycles(cal, "2026-12-17").every((c) => !c.free)).toBe(true);
    expect(
      servicesSchema.safeParse({
        ...cal,
        exceptions: { [date]: { ...special, changes: [...special.changes, ...special.changes] } },
      }).success,
    ).toBe(false);
  });
  it("chiusura eccezionale e intervalli sovrapposti", () => {
    const day = { kitchen: [], delivery: [], pickup: [] };
    expect(ovenCycles({ ...config, exceptions: { [date]: day } }, date)).toHaveLength(0);
    expect(
      servicesSchema.safeParse({
        ...config,
        exceptions: {
          [date]: {
            ...day,
            kitchen: [
              { from: 12, until: 25 },
              { from: 18, until: 26 },
            ],
          },
        },
      }).success,
    ).toBe(false);
  });
});
