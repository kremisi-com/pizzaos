import { expect, it } from "vitest";
import { staffingShifts } from "./staffing-shifts";

it("non somma i turni ai posti previsti e rispetta le fasce parziali", () => {
  const named = [{ riderId: "a", from: 720, until: 810 }, { riderId: "b", from: 735, until: 750 }];
  const shifts = staffingShifts(named, [
    { from: 690, until: 780, riders: 2 },
    { from: 780, until: 810, riders: 0 },

  ]);
  expect(shifts.filter(s => s.riderId === "a")).toEqual([{ riderId: "a", from: 720, until: 780 }]);
  for (let m = 0; m < 1440; m++) {
    const active = shifts.filter(s => s.from <= m && m < s.until);
    expect(new Set(active.map(s => s.riderId)).size).toBe(active.length);
    expect(active.length).toBe(m >= 690 && m < 780 ? 2 : 0);
  }
  expect(named[0]?.until).toBe(810);
});

it.each(["A", 0])("conserva l’impegno di %s fra cambio turno e rientro senza bloccare la cena", id => {
  const named = [{riderId:"A",from:690,until:720},{riderId:"B",from:740,until:800}];
  const shifts = staffingShifts(named,[{from:690,until:810,riders:1},{from:1080,until:1200,riders:1}],new Map([[id,760]]));
  expect(shifts.map(({from,until})=>[from,until])).toEqual([[760,800],[800,810],[1080,1200]]);
  expect(shifts[0]?.riderId).toBe("B");
});

it("occupa un solo posto quando restano sia un turno che il relativo viaggio",()=>{
  const shifts=staffingShifts([{riderId:"A",from:690,until:810}],[{from:690,until:810,riders:2}],new Map([["A",760]]));
  expect(shifts.map(({from,until})=>[from,until])).toEqual([[690,810],[760,810]]);
});
