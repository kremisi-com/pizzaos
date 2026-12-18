import Image from "next/image";
import styles from "./capacity.module.css";

const slots = [
  ["20:00", 26],
  ["20:15", 28],
  ["20:30", 28],
  ["20:45", 16],
  ["21:00", 8],
  ["21:15", 6],
] as const;

export function CapacityScene({ step }: { step: number }) {
  const rows = slots.map(([time, initial]) => {
    const added = (time === "20:30" && step >= 1) || (time === "20:45" && step >= 4);
    const count = initial + (added ? 2 : 0);
    return {
      time, count,
      full: count === 30,
      suggested: time === "20:45" && step >= 2,
      tone: count === 30 ? "full" : count >= 26 ? "busy" : "free",
    };
  });

  return (
    <div className={styles.board}>
      <div className={styles.sidebar}>
        <Image src="/brand/logo-horizontal-color.svg" alt="PizzaOS" width={120} height={32} />
        <span>Ordini</span>
        Dashboard
      </div>
      <div className={styles.table}>
        <div className={styles.toolbar}>
          <strong>Capacità della cucina</strong>
          <span>Filtri</span><b>+ Nuova fascia</b>
        </div>
        <div className={styles.labels}>
          <span>Fascia oraria</span><span>Capacità</span><span>Disponibilità</span>
        </div>
        {rows.map(({ time, count, suggested, tone }) => (
          <div className={styles.row} key={time} data-tone={tone} data-highlight={suggested && step >= 4}>
            <strong>{time}</strong>
            <div>
              {count}/30
              <div className={styles.track}><div style={{ width: count / 30 * 100 + "%" }} /></div>
            </div>
            <b>{tone === "full" ? "Completa" : tone === "busy" ? "Quasi piena" : "Disponibile"}</b>
          </div>
        ))}
      </div>
      <div className={styles.phone}>
        <strong>Quando vuoi ricevere il tuo ordine?</strong>
        {rows.slice(2).map(({ time, full, suggested }) => (
          <div key={time} data-tone={full ? "full" : "free"} data-highlight={full || suggested}>
            <b>{time}</b>
            {full ? "Non disponibile" : suggested ? "Consigliato" : "Disponibile"}
            {suggested && step >= 3 && <span>✓</span>}
          </div>
        ))}
      </div>
    </div>
  );
}
