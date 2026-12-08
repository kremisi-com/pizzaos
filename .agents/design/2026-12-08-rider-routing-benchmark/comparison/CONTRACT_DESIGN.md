# Contratto

```ts
type BenchmarkMethod = "suggested" | "arrival" | "nearest" | "deadline";
interface TimedBenchmarkRow {
  method: BenchmarkMethod;
  route: TimedRoute;
  lateCount: number;
  lateMinutes: number;
}
declare function benchmarkTimedRoutes(input: TimedInput, suggested: TimedRoute): TimedBenchmarkRow[];
```

`TimedInput` e `TimedRoute` sono i tipi del tester. `TimedOrder` accetta `receivedAt?: number` in minuti di scenario. Il giro suggerito è quello restituito per lo stesso input. La funzione restituisce, nell'ordine indicato, le quattro righe con gli stessi identificativi di consegna e ritiro. Con nessuna consegna restituisce un elenco vuoto. `lateCount` conta le consegne fuori fascia e `lateMinutes` somma i rispettivi ritardi non arrotondati. Distanza, durata, attesa e ritardi usano le stesse regole del giro suggerito. Lo scenario non viene modificato.
