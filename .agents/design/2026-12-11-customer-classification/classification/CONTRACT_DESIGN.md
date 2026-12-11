# Contratto

Le route amministrative sono sotto `/v1/pilot/stores/:id/customer-classification`. GET restituisce `{ tags, customers }`, dove ogni cliente classificato è indicizzato per ID account e contiene `{ blacklist, goldenlist, tagIds }`. Le chiavi assenti equivalgono a falsi e lista vuota.

```ts
interface CustomerClassification {
  blacklist: boolean;
  goldenlist: boolean;
  tagIds: string[];
}
type Change<T> = { expected: T; value: T };
interface CustomerClassificationMutation {
  blacklist?: Change<boolean>;
  goldenlist?: Change<boolean>;
  tags?: Record<string, Change<boolean>>;
}
```

PATCH `/customers/:customerId` applica le sole modifiche inviate e restituisce lo stato. PUT `/tags/:tagId` usa `{ expected: string | null, value: string | null }`, con null per assenza ed eliminazione. Le due scritture verificano permessi, collegamento alla sede e precondizioni nella transazione della sede. Un conflitto restituisce 409, una sede vietata 403. Un risultato già applicato è idempotente.

Il catalogo cliente restituisce solo prodotti autorizzati. `GET /v1/pilot/stores/:id?audience=public` usa il catalogo pubblico anche per un account autenticato. `goldenOnly` è configurabile nelle bozze di menu. `cashAllowed: false` nel catalogo o nel preventivo indica il requisito di pagamento online. L'assenza del campo equivale al comportamento ordinario.

La validazione economica rilegge l'account e rifiuta un nuovo tentativo non autorizzato anche dopo un preventivo valido. Il codice `online_payment_required` rifiuta i contanti dovuti e le nuove aggiunte a ordini in contanti effettuati prima della restrizione. Un prodotto riservato richiesto senza accesso restituisce `product_unavailable`. Il recupero di una richiesta già ammessa preserva l'esito originale.
