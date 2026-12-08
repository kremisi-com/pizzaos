# Contratto

```ts
interface ImportedOrder {
  id: string;
  point: { latitude: number; longitude: number };
  starts: number;
  ends: number;
  receivedAt?: number;
}
declare function parseOrdersCsv(csv: string): ImportedOrder[];
type ImportAction = { type: "import-orders"; orders: readonly ImportedOrder[] };
```

Le intestazioni obbligatorie sono `id`, `latitudine`, `longitudine`, `inizio_fascia` e `fine_fascia`. `ricevuto_alle` è facoltativa. Gli orari usano `HH:mm` nello stesso giorno e la fine può essere `24:00`. Il parser restituisce gli ordini nell'ordine del file o solleva un errore italiano con il numero di riga per i dati non validi. Ad esempio `X;45,61;8,85;19:00;19:30` diventa un ordine con coordinate numeriche e fascia 1140–1170.

Il reducer accetta ordini tutti convalidati come singola sostituzione locale, converte orari e fasce nel giorno dell'ora simulata, ricalcola il giro e registra la sostituzione. L'identità operativa è verificata dal normale accesso pagina. Il caricamento resta nello scenario locale.
