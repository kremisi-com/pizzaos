# Contratto

`GET /v1/pilot/rider/deliveries` aggiunge `slotStartsAt?: string` e `slotEndsAt?: string` a `RiderDelivery`, con gli istanti promessi registrati nella quote dell'ordine. La fine è omessa per gli ordini storici privi del dato. L'inizio può mancare in letture da una versione precedente. Il confine continua a restituire la vista minima autorizzata.

```ts
declare function planOperationalRiderRoute<T extends RouteStop & { slotStartsAt?: string; slotEndsAt?: string }>(
  stops: readonly T[], position: Coordinates | null, now: number
): RiderRoute<T>;
```

`now` è il timestamp corrente in millisecondi Unix. Una fascia vale se entrambe le estremità sono istanti interpretabili e la fine segue l'inizio. Percorsi e distanze descrivono l'ordine restituito. Il suggerimento è di sola lettura.
