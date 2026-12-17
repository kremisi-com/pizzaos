import Image from "next/image";
import { useState } from "react";
import type { Scene } from "./player";

const currency = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
});
export const money = (price: number) => currency.format(price);

function Food({
  name = "Margherita",
  priority = false,
}: {
  name?: string;
  priority?: boolean;
}) {
  return (
    <Image
      priority={priority}
      className="food"
      alt={name}
      width={480}
      height={480}
      sizes="(max-width: 700px) 55vw, 260px"
      src={`/images/${name.toLowerCase()}.jpg`}
    />
  );
}
function Choices({
  labels,
  value,
  choose,
}: {
  labels: string[];
  value: number;
  choose: (n: number) => void;
}) {
  return (
    <div className="pills">
      {labels.map((label, i) => (
        <button
          type="button"
          key={label}
          aria-pressed={i === value}
          onClick={() => choose(i)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
function Chart({ values }: { values: number[] }) {
  return (
    <div aria-hidden className="bars">
      {values.map((height, i) => (
        <i key={i} style={{ height: height + "%" }} />
      ))}
    </div>
  );
}

export const Hero: Scene = ({ step }: { step: number }) => {
  const [picked, pick] = useState<number>();
  const phase = picked ?? step;
  const labels = [
    "Conferma ordine",
    "In preparazione",
    "In consegna",
    "Consegnato",
  ];
  return (
    <div className="devices">
      <article className="board panel">
        <b>
          <Image
            src="/brand/icon-color.svg"
            width={28}
            height={28}
            alt="PizzaOS"
          />{" "}
          Ordini di oggi
        </b>
        <strong>{phase ? 42 : 41}</strong>
        <Chart values={[23, 30, 39, 56, 48, 66, 79, 63, phase ? 98 : 31]} />
        <div className="ticket" key={phase}>
          <small>{phase ? "#42 · 20:15" : "In attesa di ordini"}</small>
          <b>{phase ? "1 × Margherita" : "Online"}</b>
          <span>{phase ? labels[phase] : "Forno disponibile"}</span>
        </div>
      </article>
      <article className="phone panel">
        <small>Il tuo ordine</small>
        <Food priority />
        <b>Margherita</b>
        <span>{money(7)} · 20:15</span>
        <button type="button" onClick={() => pick((phase + 1) % 4)}>
          {labels[phase]}
        </button>
      </article>
    </div>
  );
};

export const Conversations: Scene = ({ step }: { step: number }) => (
  <div className="duo">
    {[
      [
        "Cliente",
        "Vorrei due margherite per le 20.",
        "Alle 20 il forno è pieno. Ti va bene alle 20:15?",
        "Perfetto, passo io.",
        "Ritiro alle 20:15 · 14 €. Confermi?",
      ],
      [
        "Ristoratore",
        "Aggiungi la Marinara al menu.",
        "Indicami prezzo, ingredienti e allergeni.",
        "5 €, pomodoro, aglio e origano. Contiene glutine.",
        "Marinara · 5 €. Vuoi pubblicarla?",
      ],
    ].map(([title, ...lines]) => (
      <article key={title} className="chat">
        <b>{title}</b>
        {lines.map((text, i) => (
          <p
            key={text}
            style={{
              visibility: i <= step ? "visible" : "hidden",
              opacity: i <= step ? 1 : 0,
            }}
          >
            {text}
          </p>
        ))}
      </article>
    ))}
  </div>
);

export const Before: Scene = ({ step }: { step: number }) => {
  const [picked, pick] = useState<number>();
  const rows = [
    [
      "Ordini",
      "Telefono occupato e fogli sul banco",
      "Ordini online e al banco nella stessa coda",
    ],
    ["Forno", "Ritiri sovrapposti alle 20", "Fasce proposte in base al carico"],
    [
      "Scorte",
      "Ingredienti finiti a ordine preso",
      "Disponibilità aggiornata con le vendite",
    ],
    [
      "Consegne",
      "Clienti al telefono per sapere dov’è il rider",
      "Tracking dell’ordine in tempo reale",
    ],
  ];
  const index = picked ?? step;
  return (
    <div className="panel">
      <Choices labels={rows.map((row) => row[0])} value={index} choose={pick} />
      <div className="duo" key={index}>
        <div className="ticket">
          <small>Prima</small>
          <h3>{rows[index][1]}</h3>
        </div>
        <div className="ticket positive">
          <small>Con PizzaOS</small>
          <h3>{rows[index][2]}</h3>
        </div>
      </div>
    </div>
  );
};

export const Capacity: Scene = ({ step }: { step: number }) => {
  const [settings, set] = useState<number[]>();
  const values = settings ?? [
    step > 0 ? 3 : 2,
    step > 1 ? 8 : 6,
    step > 2 ? 15 : 10,
  ];
  const [staff, oven, minutes] = values;
  const limit = Math.floor(Math.min(staff * 0.6, oven / 5) * minutes);
  return (
    <div className="panel">
      <small>Pizze per fascia</small>
      <strong>{limit}</strong>
      {["Pizzaioli", "Pizze per infornata", "Fascia (minuti)"].map(
        (title, i) => (
          <label key={title}>
            {title} · {values[i]}
            <input
              type="range"
              min={[1, 2, 5][i]}
              max={[6, 16, 30][i]}
              step={i === 2 ? 5 : 1}
              value={values[i]}
              onChange={(event) =>
                set(
                  values.map((v, j) =>
                    i === j ? Number(event.target.value) : v,
                  ),
                )
              }
            />
          </label>
        ),
      )}
      <div className="ticket">
        Ore 20:00 · 12 già prenotate ·{" "}
        {limit > 12 ? `${limit - 12} disponibili` : "Fascia piena"}
      </div>
      <small>Esempio con 3 pizze per addetto e cottura di 5 minuti.</small>
    </div>
  );
};

export const Operations: Scene = ({ step }: { step: number }) => {
  const [orders, set] = useState<number[]>();
  const stages = orders ?? [step, Math.max(0, step - 1), 0];
  const labels = ["In attesa", "Al forno", "Pronta", "Consegnata"];
  return (
    <div className="panel">
      <b>Comande · 20:00</b>
      {stages.map((phase, i) => (
        <button
          type="button"
          key={i}
          className="order"
          onClick={() => set(stages.map((v, j) => (i === j ? (v + 1) % 4 : v)))}
        >
          <span>
            #{42 + i} · {["Margherita", "Marinara", "Diavolita"][i]}
          </span>
          <b key={phase}>{labels[phase]} →</b>
        </button>
      ))}
      <small>Tocca una comanda per cambiare lo stato.</small>
    </div>
  );
};

const pizzas = ["Marinara", "Margherita", "Diavolita"];
const ingredients = ["Aglio e origano", "Mozzarella", "Mozzarella e salamino"];
const prices = [5, 7, 9];

export const Builder: Scene = ({ step }: { step: number }) => {
  const [picked, pick] = useState<number>();
  const index = picked ?? [0, 1, 2, 1][step];
  return (
    <div className="panel">
      <Choices labels={ingredients} choose={pick} value={index} />
      <div className="duo">
        <Food name={pizzas[index]} />
        <div className="ticket" key={index}>
          <small>Comanda</small>
          <h3>{pizzas[index]}</h3>
          <span>Pomodoro · {ingredients[index]}</span>
          <span>
            Allergeni dichiarati · glutine{index > 0 ? ", latte" : ""}
          </span>
          <b>{money(prices[index])}</b>
        </div>
      </div>
    </div>
  );
};

export const Group: Scene = ({ step }: { step: number }) => {
  const [basket, set] = useState<number[]>();
  const [done, confirm] = useState(false);
  const items = basket ?? [
    step > 1 ? 2 : 1,
    step > 0 ? 1 : 0,
    step > 2 ? 1 : 0,
  ];
  return (
    <div className="panel">
      <b>Carrello condiviso</b>
      {items.map((status, i) => (
        <button
          type="button"
          className="order"
          key={i}
          disabled={done}
          onClick={() => set(items.map((s, j) => (i === j ? (s + 1) % 3 : s)))}
        >
          <span>
            {["Tu", "Sara", "Luca"][i]} · {pizzas[i]} · {money(prices[i])}
          </span>
          <b>{["Aggiungi", "Paga", "Pagato ✓"][status]}</b>
        </button>
      ))}
      <h3>
        {money(items.reduce((sum, v, i) => sum + (v ? prices[i] : 0), 0))}
      </h3>
      <button
        className="action"
        disabled={!done && (!items.includes(2) || items.includes(1))}
        onClick={() => confirm(!done)}
      >
        {done ? "Ordine confermato ✓ · Modifica" : "Conferma dopo i pagamenti"}
      </button>
    </div>
  );
};

export const Inventory: Scene = ({ step }: { step: number }) => {
  const [sold, set] = useState<number>();
  const count = sold ?? step * 2;
  return (
    <div className="panel">
      <small>Mozzarella · 100 g a pizza</small>
      <strong>{(6 - count) * 100} g</strong>
      <progress max={6} value={6 - count} />
      <div className="ticket">
        <b>Margherita · {count < 6 ? "Disponibile" : "Esaurita"}</b>
        <span>
          {count} vendute · {count * 100} g consumati
        </span>
      </div>
      <div className="pills">
        <button disabled={count === 6} onClick={() => set(count + 1)}>
          Vendi una pizza
        </button>
        <button onClick={() => set(0)}>Ripristina scorte</button>
      </div>
    </div>
  );
};

export const Delivery: Scene = ({ step }: { step: number }) => {
  const [route, choose] = useState<number>();
  const [stop, locate] = useState<number>();
  const fast = route ?? Number(step >= 2);
  const stops = fast
    ? [
        [36, 150],
        [120, 56],
        [246, 74],
        [311, 158],
      ]
    : [
        [36, 150],
        [246, 74],
        [120, 56],
        [311, 158],
      ];
  const index = stop ?? step;
  return (
    <div className="panel">
      <Choices
        labels={["Standard · 28 min", "Ottimizzato · 19 min"]}
        choose={choose}
        value={fast}
      />
      <svg
        viewBox="0 0 350 210"
        role="img"
        aria-label="Percorso simulato"
        className="route"
      >
        <pattern
          id="blocks"
          width="72"
          height="48"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-16)"
        >
          <rect width="66" height="42" rx="6" fill="#e7dfcc" />
        </pattern>
        <rect width="350" height="210" fill="url(#blocks)" />
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinejoin="round"
          points={stops.join(" ")}
        />
        {stops.map(([cx, cy], i) => (
          <circle
            key={i}
            cx={cx}
            cy={cy}
            r="8"
            fill="white"
            stroke="currentColor"
            strokeWidth="3"
          />
        ))}
        <circle
          cx={stops[index][0]}
          cy={stops[index][1]}
          r="13"
          fill="var(--color-tomato)"
          stroke="white"
          strokeWidth="3"
        />
      </svg>
      <label>
        Tracking cliente ·{" "}
        {index === 3
          ? "Consegnato"
          : `Arrivo fra ${Math.round(((fast ? 19 : 28) * (3 - index)) / 3)} min`}
        <input
          type="range"
          min="0"
          max="3"
          value={index}
          onChange={(e) => locate(Number(e.target.value))}
        />
      </label>
    </div>
  );
};

export const Marketing: Scene = ({ step }: { step: number }) => {
  const [picked, pick] = useState<number>();
  const i = picked ?? step;
  return (
    <div className="panel">
      <Choices
        labels={["Fedeltà", "Coupon", "Email", "Notifiche Push"]}
        choose={pick}
        value={i}
      />
      <div className="duo">
        <div>
          <small>Gestionale</small>
          <h3>
            {
              [
                "Decimo ordine",
                "Primo acquisto",
                "Clienti inattivi",
                "Nuova pizza",
              ][i]
            }
          </h3>
        </div>
        <div className="phone" key={i}>
          <small>PizzaOS</small>
          <Food />
          <div className="ticket">
            {
              [
                "Hai guadagnato una pizza!",
                "Usa il codice BENVENUTO",
                "Ci manchi! Ecco un regalo per te.",
                "Scopri la pizza del mese",
              ][i]
            }
          </div>
        </div>
      </div>
    </div>
  );
};

export const Analytics: Scene = ({ step }: { step: number }) => {
  const [picked, pick] = useState<number>();
  const i = picked ?? step;
  return (
    <div className="panel">
      <Choices
        labels={["Ordini", "Incassi", "Trend di vendita", "Performance Menu"]}
        choose={pick}
        value={i}
      />
      <small>
        {["Oggi", "Oggi", "In arrivo con Grow", "In arrivo con Complete"][i]}
      </small>
      <strong>{["124", money(1640), "+12%", "Margherita"][i]}</strong>
      <Chart
        values={
          [
            [25, 45, 36, 56, 74, 92, 77],
            [36, 61, 42, 37, 96, 76, 61],
            [30, 42, 39, 57, 79, 72, 98],
            [95, 80, 74, 55, 47, 38, 21],
          ][i]
        }
      />
      <span>
        {i === 3
          ? "38 ordini · Prima per quantità"
          : i === 2
            ? "Ultimi 7 giorni"
            : "Dalle 18 alle 24"}
      </span>
    </div>
  );
};

export const Photos: Scene = ({ step }: { step: number }) => {
  const [picked, pick] = useState<number>();
  const i = picked ?? Number(step > 0);
  const item = step === 3 ? 1 : 0;
  return (
    <div className="panel">
      <Choices labels={["Prima", "Dopo"]} choose={pick} value={i} />
      {i ? (
        <div className="duo">
          <Food name={pizzas[item]} />
          <div className="ticket">
            <small>Menu digitale</small>
            <h3>{pizzas[item]}</h3>
            <b>{money(prices[item])}</b>
            <span>Pomodoro · {ingredients[item]}</span>
          </div>
        </div>
      ) : (
        <div className="paper">
          MENU
          <br />
          Marinara ........ 5 €<br />
          Margherita ...... 7 €<br />
          Diavolita ........ 9 €
        </div>
      )}
      <small>
        Importazione iniziale con Essential · Fotografie AI con Grow
      </small>
    </div>
  );
};

export const Fiscal: Scene = ({ step }: { step: number }) => {
  const [picked, pick] = useState<number>();
  const i = picked ?? Math.min(2, step);
  return (
    <div className="panel">
      <small>In arrivo con Complete</small>
      <strong>{money(14)}</strong>
      <button className="action" onClick={() => pick((i + 1) % 3)}>
        {["Simula pagamento", "Stampa scontrino", "Nuova simulazione"][i]}
      </button>
      {i === 2 && (
        <div className="paper">
          SCONTRINO DIMOSTRATIVO
          <br />2 × Margherita ... 14,00 €<br />
          PAGATO · SENZA VALORE FISCALE
        </div>
      )}
    </div>
  );
};

export const scenes = {
  hero: Hero,
  ai: Conversations,
  before: Before,
  capacity: Capacity,
  operations: Operations,
  builder: Builder,
  group: Group,
  inventory: Inventory,
  delivery: Delivery,
  marketing: Marketing,
  analytics: Analytics,
  photos: Photos,
  fiscal: Fiscal,
};
