import { expect, it } from "vitest";
import { createDefaultWeeklyOrderSchedule } from "./individual-ordering";
import { emptyPlanningDay } from "./operational-board";
import { effectivePlanningDay, mealHours, staffingFor } from "./meal-staffing";

it("eredita gli orari, rispetta le chiusure e separa anche un orario continuato", () => {
  const schedule = createDefaultWeeklyOrderSchedule();
  schedule.days[0]!.windows = [{startMinute:660,endMinute:1320,capacity:1}];
  schedule.days[1]!.windows = [];
  expect(mealHours(schedule,0,"","lunch",960).open).toEqual([{from:660,until:960}]);
  expect(mealHours(schedule,0,"","dinner",960).open).toEqual([{from:960,until:1320}]);
  expect(mealHours(schedule,1,"","dinner",960).open).toEqual([]);
});

it("una modifica del sabato a cena conserva il pranzo e i campi ereditati", () => {
  const defaults = { lunch:{cooks:1,riders:0}, dinner:{cooks:2,riders:2} };
  const day = { ...emptyPlanningDay(), meals:{dinner:{riders:3,bands:[{from:1170,until:1320,cooks:3,riders:4}]}} };
  expect(staffingFor(defaults,day,"lunch",720)).toEqual(defaults.lunch);
  expect(staffingFor(defaults,day,"dinner",1170)).toEqual({cooks:3,riders:4});
  expect(staffingFor(defaults,day,"dinner",1320)).toEqual({cooks:2,riders:3});
});

it("la deroga del pranzo continua a ereditare cena, turni e campi non modificati",()=>{
  const day={...emptyPlanningDay(),meals:{lunch:{cooks:3},dinner:{riders:4}},shifts:[{riderId:"a",from:1080,until:1260}]};
  const result=effectivePlanningDay(day,{...emptyPlanningDay(),inheritWeek:true,meals:{lunch:{riders:0}}});
  expect(result.meals).toEqual({lunch:{cooks:3,riders:0},dinner:{riders:4}});
  expect(result.shifts).toEqual(day.shifts);
});
