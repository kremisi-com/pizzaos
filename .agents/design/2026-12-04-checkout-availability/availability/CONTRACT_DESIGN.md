# Contratto pubblico

Esportazioni `@pizzaos/domain` aggiunte in individual-ordering.ts (entry esistente):

```ts
interface IndividualAvailabilityIssue {
  lineIndex: number;
  productId: string;
  name: string;
  requestedQuantity: number;
  availableQuantity: number;
  reason: 'unavailable' | 'quantity' | 'shared_stock';
}
interface IndividualAvailability {
  storeId: string;
  lines: IndividualLine[];
  issues: IndividualAvailabilityIssue[];
}
```

`OrderingError` e risposta HTTP 409 aggiungono `availability?: IndividualAvailability` solo per inventory_changed/product_unavailable. `IndividualApiError(code, message, availability?)` conserva il dettaglio validato dal trasporto. Le firme quote/checkout non cambiano. Campo omesso = nessuna azione sicura disponibile; null/malformato non abilita correzioni. Non espone ingredienti, dosi o riserve.

`lines` è copia delle righe esatte della richiesta, note comprese; l'ordine è significativo, quello delle chiavi oggetto no. Indici zero-based. Tutte le issues hanno quantità intere non negative e availableQuantity < requestedQuantity. Le righe di un prodotto possono avere diverse personalizzazioni e restano distinte. `quantity` indica limite della singola riga considerando tutte le altre; `shared_stock` indica una scelta fra righe che consumano la stessa risorsa scarsa. Una correzione non garantisce disponibilità futura né elimina altri conflitti.

Il servizio genera questi dati nello stesso contesto autorevole di quote/invio; l'invio continua a bloccare i conflitti prima del provider/commit economico. Il client confronta sede e snapshot righe, applica una sola correzione al draft corrente attraverso il suo writer esistente, invalida tutti i dettagli precedenti e rilegge. Nessun nuovo endpoint di scrittura server.

Al clic, se il draft locale persistito espone altre righe/sede rispetto alla verifica, rifiutare la correzione e invitare a riaprire il carrello senza sovrascriverlo. Se espone le stesse righe e modifiche indipendenti ai campi di checkout, conservarle applicando la sola quantità scelta. La validazione economica resta sempre nella transazione server, non nel confronto del browser.

Ingressi verificabili esistenti: createOrderingService(options).quote(cart), .checkout(actor,input); createIndividualApi().quote(cart); IndividualOrderingScreen con props api, contactApi, view='checkout'. Test infrastrutturali esistenti possono essere consultati per costruire fixture, senza leggere implementazione della feature. Scrivere test nuovi in `services/checkout-api/src/checkout-availability.contract.test.ts` e `apps/client/src/test/checkout-availability.test.tsx`, con eventuale test trasporto nello stesso file client. Non cambiare altri file.
