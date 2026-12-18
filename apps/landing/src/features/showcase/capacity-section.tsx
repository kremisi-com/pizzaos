import layout from "../home/components/intelligent-orders-section.module.css";
import { CapacityScene } from "./capacity-scene";
import styles from "./capacity.module.css";
import { Player } from "./player";

const benefits = [
  {
    title: "Capacità produttiva intelligente",
    text: "Tiene conto del forno, del personale e degli ordini già ricevuti.",
    path: "M12 2c1 6-5 7-2 12 2 1 4-2 4-5 8 6 5 13-2 13S2 15 7 9c0 3 2 4 2 4",
  },
  {
    title: "Orari suggeriti automaticamente",
    text: "Se una fascia è piena, il cliente viene indirizzato verso quelle ancora disponibili.",
    path: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
  },
  {
    title: "Più pizze, senza sovraccarichi",
    text: "Riempi le fasce meno richieste e sfrutta al massimo la capacità della tua pizzeria.",
    path: "M3 21v-6l6-6 4 3 8-9m-6 0h6v6M9 15v6m6-5v5m6-9v9",
  },
];

export function CapacitySection() {
  return (
    <section id="capacity" className={layout.section}>
      <div className={`${layout.inner} ${styles.layout}`}>
        <div>
          <h2 className={layout.title}>
            Più pizze, meno caos. <span>Anche il sabato sera.</span>
          </h2>
          <p className={layout.subtitle}>
            PizzaOS distribuisce gli ordini in base alla capacità del forno e della tua squadra,
            suggerendo ai clienti gli orari disponibili per sfruttare al meglio ogni fascia di produzione.
          </p>
          <div className={`${layout.pillars} ${styles.features}`}>
            {benefits.map(({ title, text, path }) => (
              <div className={layout.pillar} key={title}>
                <span className={layout.pillarIcon} aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d={path} /></svg>
                </span>
                <div><h3>{title}</h3><p>{text}</p></div>
              </div>
            ))}
          </div>
        </div>
        <div className={styles.visual} aria-hidden="true">
          <Player Scene={CapacityScene} steps={4} />
        </div>
      </div>
    </section>
  );
}
