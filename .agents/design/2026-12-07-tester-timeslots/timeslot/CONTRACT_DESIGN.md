# Contratto

Il modulo `@/features/rider-path-tester/simulation` mantiene gli ingressi esistenti e aggiunge a `scenario` il campo `slotMinutes: number`. Ogni tappa espone `slots: SlotSelection | null` al posto degli orari manuali.

```ts
export interface SlotSelection { start: number; count: number }
/** Ricava gli istanti assoluti della finestra da inviare all'ottimizzatore. */
export function timeWindow(stop: StopDraft, slotMinutes: number): { starts: number; ends: number } | null;
// Nuove azioni SimulationAction
type SlotActions =
  | { type: "resize-slots"; minutes: number }
  | { type: "select-slots"; id: string; first: number; last: number };
```

`start`, `first` e `last` sono minuti assoluti dall'origine del giorno simulato, multipli della durata globale. Il numero di slot è positivo. `select-slots` accetta gli estremi in entrambi gli ordini. Se una durata invalida o una selezione fuori griglia arriva al reducer, lo scenario conserva il valore corrente. Le azioni esistenti di ora, carico, coordinate ed esecuzione restano disponibili.

La pagina espone il campo «Durata timeslot (min)», i comandi «Timeslot» sulle schede, un gruppo selettore «Timeslot ordine A» (ID effettivo) e bottoni slot con etichette come «19:00–19:30». L'attributo premuto mostra l'appartenenza alla selezione. Un ordine senza fascia mostra «Seleziona timeslot» nella sua scheda. L'editor sulla mappa è raggiungibile attivando il marker del cliente, che ha il nome «A» (ID effettivo). Il contenitore mappa mantiene il nome «Mappa di Busto Arsizio».
