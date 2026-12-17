import type { Scene } from "./player";

const currency = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
});
export const money = (price: number) => currency.format(price);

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
