# Contratto

Il modulo di calcolo `@/features/rider-path-tester/timed-route` è puro. I minuti sono relativi al giorno simulato e possono superare la mezzanotte. Gli orari in uscita indicano la consegna dopo il tempo alla tappa. Tutte le distanze sono chilometri in linea d'aria.

```ts
interface Coordinates { latitude: number; longitude: number }
export interface TimedOrder {
  id: string;
  point: Coordinates;
  starts: number;
  ends: number;
  state: "onboard" | "underway" | "pending";
}
export interface TimedInput {
  origin: Coordinates;
  store: Coordinates;
  now: number;
  speedKmH: number;
  deliveryMinutes: number;
  pickupMinutes: number;
  orders: readonly TimedOrder[];
}
export interface TimedLeg {
  kind: "pickup" | "delivery";
  ids: string[];
  point: Coordinates;
  distanceKm: number;
  arrival: number;
  time: number;
  waitMinutes: number;
  lateMinutes: number;
}
export interface TimedRoute { legs: TimedLeg[]; distanceKm: number; finish: number }
export interface RouteConflict { id: string; baselineTime: number; proposedTime: number; deadline: number }
export interface TimedComparison {
  baseline: TimedRoute;
  suggested: TimedRoute;
  rejected: TimedRoute | null;
  conflicts: RouteConflict[];
}
/** Paragona il giro a bordo ai giri con unico ritiro. In conflitto conserva il giro di base. */
export function compareTimedRoutes(input: TimedInput): TimedComparison;
```

Il chiamante passa coordinate e parametri validi, fasce ordinate e identificativi univoci. Il ritiro espone gli ID effettivamente ritirati in quell'unica tappa. A parità di punteggio e distanza il percorso è deterministico. `rejected` e `conflicts` descrivono una variante che serve tutto il nuovo carico in fascia ma peggiora il giro a bordo, quando le varianti che tutelano il carico non possono servirlo in tempo. In tal caso `suggested` restituisce il giro di base. Se il nuovo carico è in ritardo anche nella migliore variante senza questa protezione, il giro suggerito conserva la protezione e mostra il ritardo. Se l'ordine a bordo era già stimato in ritardo, il confronto vieta di aumentare quel ritardo.

Il tester mantiene l'accesso admin esistente. Interazioni osservabili: «Ora simulata», «Velocità effettiva (km/h)», «Tempo per consegna (min)», «Tempo di ritiro (min)», «Inizio fascia», «Fine fascia», «Stato», «Aggiungi tappa», «Esegui prossima tappa», «Sequenza», «Giro attuale», «Conflitto di rientro», «Registro eventi», «Mappa di Busto Arsizio», «Ripristina esempio». Stati «A bordo», «In consegna», «Da ritirare», «Consegnata», «Problema segnalato».
