# Contratto

Il GET autenticato /v1/pilot/rider/deliveries aggiunge il campo richiesto `storeLocation: { latitude: number; longitude: number }` a ciascun `RiderDelivery`. Le coordinate della sede sono quelle canoniche dell'ordine assegnato. La risposta conserva l'ordine di base e le autorizzazioni esistenti. Il GPS non entra nel contratto HTTP.

Il modulo pubblico interno ad admin `@/features/rider-path` espone queste firme.

```ts
export interface Coordinates { latitude: number; longitude: number }
export interface RouteStop {
  orderId: string;
  storeId: string;
  status: "ready" | "out_for_delivery";
  issue: unknown;
  address: Coordinates | null;
  storeLocation: Coordinates | null;
}
export interface RouteLeg { orderId: string; to: Coordinates; distanceKm: number }
export interface RoutePath { origin: Coordinates; legs: RouteLeg[] }
export interface RiderRoute<T extends RouteStop> {
  deliveries: T[];
  paths: RoutePath[];
  totalDistanceKm: number;
}
/** Accetta coordinate finite nei rispettivi intervalli, inclusi gli zeri. */
export function validCoordinates(value: Coordinates | null | undefined): value is Coordinates;
/** Ordina tutte le tappe senza mutare l'input e restituisce le tratte calcolabili. */
export function planRiderRoute<T extends RouteStop>(stops: readonly T[], position: Coordinates | null): RiderRoute<T>;
```

Le consegne sono identificate univocamente da `orderId`. `issue` nullo indica che la tappa è percorribile. Le tratte includono il percorso fino all'ultima tappa valida, compresi i segmenti verso le tappe avviate, senza ritorno. Il totale somma le tratte. Una sede con origine assente e senza GPS mostra le tappe nell'ordine di ingresso. Le sequenze fino a 14 tappe da ottimizzare raggiungono il minimo. Le code più grandi hanno un calcolo limitato.

L'area rider mantiene i props e le azioni esistenti. Il tester richiede una sessione reale amministrativa verificata sul server, senza endpoint propri.
