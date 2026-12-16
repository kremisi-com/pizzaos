import { emptyPlanningDay, effectivePlanningDay, mealHours, staffingFor, type Meal, type MealOverride, type PlanningDay, type Staffing, type WeeklyOrderSchedule } from "@pizzaos/domain";
import { StaffingCounts } from "./staffing-counts";
import styles from "./meal-staffing.module.css";
import board from "./operational-board.module.css";

export const weekdays = ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"];
export const meals: Meal[] = ["lunch", "dinner"];
export const titles = { lunch: "Pranzo", dinner: "Cena" };

function clock(value: number) {
  return [Math.floor(value / 60) % 24, value % 60].map(n => String(n).padStart(2, "0")).join(":");
}

export function MealWeek({ schedule, defaults, split, week, date, exception, update }: {
  schedule: WeeklyOrderSchedule;
  defaults: Record<Meal, Staffing>;
  split: number;
  week: PlanningDay[];
  date: string;
  exception?: PlanningDay;
  update(index: number, next: PlanningDay): void;
}) {
  const selected = date ? (new Date(date + "T12:00Z").getUTCDay() + 6) % 7 : undefined;
  const rows = week.flatMap((day, i) => {
    if (selected !== undefined && selected !== i) return [];
    return [{ day, i, hours: {
      lunch: mealHours(schedule, i, date, "lunch", split),
      dinner: mealHours(schedule, i, date, "dinner", split)
    }}];
  });
  const visible = meals.filter(meal => rows.some(row => row.hours[meal].open.length || (date ? exception : row.day)?.meals?.[meal]));
  return <div className={styles.group}>
    {rows.map(({day, i, hours}) => <div key={i} className={styles.row}>
      <strong>{weekdays[i]}</strong>
      <div className={styles.meals}>
        {!visible.length && "—"}
        {visible.map(meal => {
          const { open, delivery } = hours[meal];
          const title = titles[meal];
          const label = weekdays[i] + " · " + title;
          const effective = effectivePlanningDay(day, exception);
          const counts = staffingFor(defaults, effective, meal);
          const inherited = date ? staffingFor(defaults, day, meal) : defaults[meal];
          const target = date ? exception : day;
          const override = target?.meals?.[meal];
          const bands = effective.meals?.[meal]?.bands ?? [];
          function set(value: MealOverride) {
            const next = { ...target?.meals };
            if (Object.keys(value).length) next[meal] = value;
            else delete next[meal];
            const changed: PlanningDay = { ...(target ?? { ...emptyPlanningDay(), inheritWeek: true }), meals: next };
            if (!Object.keys(next).length) delete changed.meals;
            update(i, changed);
          }
          if (!open.length) return <div key={meal} className={styles.service}>{title} —
            {override && <button className={board.button} type="button" aria-label={"Ripristina " + label}
              onClick={() => set({})}>Ripristina</button>}
          </div>;
          function changeBands(next: typeof bands) {
            const value = { ...override };
            if (next.length || (date && day.meals?.[meal]?.bands?.length)) value.bands = next;
            else delete value.bands;
            set(value);
          }
          const gap = open.flatMap(range => {
            let from = range.from;
            const gaps = [];
            for (const band of [...bands].sort((a,b) => a.from - b.from)) {
              if (band.from > from) gaps.push({ from, until: Math.min(range.until, band.from) });
              from = Math.max(from, band.until);
              if (from >= range.until) break;
            }
            if (from < range.until) gaps.push({ from, until: range.until });
            return gaps;
          })[0];
          return <div key={meal} className={styles.service}>
            <strong>{title}</strong>
            <small>{open.map(o => clock(o.from) + " – " + clock(o.until)).join(", ")}</small>
            <StaffingCounts context={label} counts={counts} delivery={!!delivery.length}
              change={(key,value) => {
                const next = { ...override, [key]: value };
                if (value === inherited[key]) delete next[key];
                set(next);
              }} />
            {override && <button className={board.button} type="button" aria-label={"Ripristina " + label}
              onClick={() => set({})}>Ripristina</button>}
            {bands.map((band, j) => {
              const context = label + " · " + (j + 1);
              const change = (patch: Partial<typeof band>) =>
                changeBands(bands.map((v,k) => k === j ? {...v,...patch} : v));
              return <div key={j} className={styles.band}>
                <div className={styles.counts}>
                  {(["from","until"] as const).map(key => <label key={key} className={board.field}>
                    {key === "from" ? "Inizio" : "Fine"}
                    <input type="time" required value={clock(band[key])}
                      onChange={event => {
                        const minute = event.target.valueAsNumber / 60000;
                        if (Number.isFinite(minute)) change({[key]: key === "until" && !minute ? 1440 : minute});
                      }} />
                  </label>)}
                </div>
                <StaffingCounts context={context} counts={band} delivery={!!delivery.length}
                  change={(key,value) => change({[key]: value})}/>
                <button type="button" className={board.button}
                  onClick={() => changeBands(bands.filter((_,k) => k !== j))}>Rimuovi fascia</button>
              </div>;
            })}
            {gap && <button type="button" className={board.button} aria-label={"Aggiungi fascia oraria · " + label}
              onClick={() => changeBands([...bands, {...counts, ...gap}])}>+ Aggiungi fascia oraria</button>}
          </div>;
        })}
      </div>
    </div>)}
  </div>;
}
