import { mealHours, type DeliveryPlanning, type MealStaffing, type PlanningDay, type WeeklyOrderSchedule } from "@pizzaos/domain";
import { MealWeek, meals, titles } from "./meal-week";
import { StaffingCounts } from "./staffing-counts";
import styles from "./meal-staffing.module.css";
import board from "./operational-board.module.css";

export function MealDefaults({ planning, schedule, week, change, changeWeek }: {
  planning: DeliveryPlanning;
  schedule: WeeklyOrderSchedule;
  week: PlanningDay[];
  change(value: DeliveryPlanning): void;
  changeWeek(value: PlanningDay[]): void;
}) {
  const defaults = planning.staffing;
  function edit(value: MealStaffing) {
    change({ ...planning, staffing: value });
  }
  return <section className={styles.group}>
    <label>
      <input type="checkbox" checked={!!defaults} onChange={event => {
        if (event.target.checked) {
          edit({ lunch: { cooks: 1, riders: 0 }, dinner: { cooks: 1, riders: 0 }, split: 960, vehicle: "car" });
        } else {
          const next = { ...planning };
          delete next.staffing;
          change(next);
        }
      }} /> Pranzo e cena
    </label>
    {defaults && <>
      <p>Quante persone lavorano normalmente in pizzeria? I valori si applicano ai servizi aperti. Ogni rider in turno occupa un posto previsto. Puoi accettare consegne anche senza indicare i nomi.</p>
      <div className={styles.meals}>
        {meals.map(meal => {
          const hours = week.map((_,i) => mealHours(schedule,i,"",meal,defaults.split));
          if (!hours.some(day => day.open.length)) return null;
          return <div key={meal} className={styles.service}>
            <strong>{titles[meal]}</strong>
            <StaffingCounts context={titles[meal]} counts={defaults[meal]} delivery={hours.some(day => day.delivery.length > 0)}
              change={(key,value) => edit({...defaults, [meal]:{...defaults[meal],[key]:value}})}/>
          </div>;
        })}
      </div>
      <div className={board.mappingGrid}>
        <label className={board.field}>Inizio cena
          <input type="time" min="00:01" required
            value={String(Math.floor(defaults.split / 60)).padStart(2,"0") + ":" + String(defaults.split % 60).padStart(2,"0")}
            onChange={event => {
              const split = event.target.valueAsNumber / 60000;
              if (Number.isFinite(split)) edit({...defaults, split});
            }} />
        </label>
        <label className={board.field}>Mezzo predefinito
          <select value={defaults.vehicle} onChange={event => {
            const vehicle = event.target.value;
            if (vehicle === "car" || vehicle === "bike" || vehicle === "scooter") edit({...defaults, vehicle});
          }}>
            <option value="car">Auto</option>
            <option value="scooter">Scooter</option>
            <option value="bike">Bici</option>
          </select>
        </label>
      </div>
      <details>
        <summary>Personalizza la settimana</summary>
        <MealWeek schedule={schedule} defaults={defaults} split={defaults.split} week={week} date=""
          update={(index,next) => changeWeek(week.map((current,i) => i === index ? next : current))} />
      </details>
    </>}
  </section>;
}
