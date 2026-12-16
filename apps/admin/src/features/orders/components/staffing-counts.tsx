import type { Staffing } from "@pizzaos/domain";
import styles from "./meal-staffing.module.css";

export function StaffingCounts({ context, counts, delivery, change }: {
  context: string;
  counts: Staffing;
  delivery: boolean;
  change: (key: keyof Staffing, value: number) => void;
}) {
  return <div className={styles.counts}>
    {(["cooks", "riders"] as const).map(key => {
      const title = key === "cooks" ? "Pizzaioli" : "Rider";
      const label = title + " · " + context;
      const value = counts[key];
      const disabled = key === "riders" && !delivery;
      return <div className={styles.count} key={key}>
        <span>{title}</span>
        {disabled ? <span>—</span> : <div className={styles.stepper}>
          <button type="button" aria-label={"− " + label} disabled={value <= 0}
            onClick={() => change(key, value - 1)}>−</button>
          <input type="number" aria-label={label} min={0} max={40} required value={value}
            onChange={event => change(key, Number(event.target.value))} />
          <button type="button" aria-label={"+ " + label} disabled={value >= 40}
            onClick={() => change(key, value + 1)}>+</button>
        </div>}
      </div>;
    })}
  </div>;
}
