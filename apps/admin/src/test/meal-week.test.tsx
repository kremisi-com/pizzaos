import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import { createDefaultWeeklyOrderSchedule, emptyPlanningDay } from "@pizzaos/domain";
import { MealWeek } from "../features/orders/components/meal-week";

afterEach(cleanupDom);

function Week({ eveningOnly = false }: { eveningOnly?: boolean }) {
  const schedule = createDefaultWeeklyOrderSchedule();
  if (eveningOnly) {
    for (const day of schedule.days) day.windows = day.windows.filter(v => v.startMinute >= 1080);
  }
  schedule.days[0]!.windows = [];
  const [week, setWeek] = useState(Array.from({length:7},emptyPlanningDay));
  return <MealWeek week={week} defaults={{lunch:{cooks:1,riders:0},dinner:{cooks:2,riders:2}}}
    split={960} date="" schedule={schedule}
    update={(index,day) => setWeek(week.map((current,i) => i===index ? day : current))} />;
}

it("nasconde il pranzo se la sede apre solo a cena e disabilita il giorno chiuso", () => {
  renderDom(<Week eveningOnly />);
  expect(domScreen.queryByText("Pranzo")).toBeNull();
  expect(domScreen.queryByLabelText("Rider · Lunedì · Cena")).toBeNull();
  expect(domScreen.getAllByText("Cena")).toHaveLength(6);
});

it("varia solo il sabato sera e ripristina i valori senza toccare il pranzo", () => {
  renderDom(<Week />);
  const count = (label:string) => domScreen.getByLabelText<HTMLInputElement>("Rider · " + label).value;
  domFireEvent.click(domScreen.getByRole("button",{name:"+ Rider · Sabato · Cena"}));
  expect(count("Sabato · Cena")).toBe("3");
  expect(count("Sabato · Pranzo")).toBe("0");
  expect(count("Venerdì · Cena")).toBe("2");
  domFireEvent.click(domScreen.getByLabelText("Aggiungi fascia oraria · Sabato · Cena"));
  expect(count("Sabato · Cena · 1")).toBe("3");
  domFireEvent.click(domScreen.getByLabelText("Ripristina Sabato · Cena"));
  expect(count("Sabato · Cena")).toBe("2");
});

it("ripristina una deroga chiusa senza dover riaprire il servizio", () => {
  const update = vi.fn();
  const schedule = createDefaultWeeklyOrderSchedule();
  const week = Array.from({length:7},emptyPlanningDay);
  schedule.days[0]!.windows = [];
  const exception = {...emptyPlanningDay(),inheritWeek:true as const,meals:{lunch:{riders:4}}};
  renderDom(<MealWeek week={week} defaults={{lunch:{cooks:1,riders:0},dinner:{cooks:2,riders:2}}}
    split={960} date="2030-01-07" schedule={schedule} exception={exception} update={update} />);
  domFireEvent.click(domScreen.getByLabelText("Ripristina Lunedì · Pranzo"));
  expect(update).toHaveBeenCalledWith(0,{...emptyPlanningDay(),inheritWeek:true});
});

it("modificare il pranzo della data non copia i turni e i valori della cena", () => {
  const update = vi.fn();
  const week = Array.from({length:7},emptyPlanningDay);
  week[0]!.meals = {dinner:{riders:4}};
  week[0]!.shifts = [{from:1080,until:1260,riderId:"a"}];
  renderDom(<MealWeek week={week} defaults={{lunch:{cooks:1,riders:0},dinner:{cooks:2,riders:2}}}
    split={960} date="2030-01-07" schedule={createDefaultWeeklyOrderSchedule()} update={update} />);
  expect(domScreen.getByLabelText<HTMLInputElement>("Rider · Lunedì · Cena").value).toBe("4");
  domFireEvent.click(domScreen.getByLabelText("+ Rider · Lunedì · Pranzo"));
  expect(update).toHaveBeenCalledWith(0,{...emptyPlanningDay(),inheritWeek:true,meals:{lunch:{riders:1}}});
});
