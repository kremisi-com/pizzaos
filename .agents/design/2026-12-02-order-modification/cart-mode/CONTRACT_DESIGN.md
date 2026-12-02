# Contratti pubblici client

Il dominio @pizzaos/domain resta invariato. Usare IndividualApi e i tipi pubblici esistenti. La feature individual-ordering esporta:

```ts
interface OrderModificationDraft { version: 1; id: string; orderId: string; customerId: string; updatedAt: string; cart: IndividualCart; }
function readOrderModification(storage: Pick<Storage, "getItem" | "removeItem">, now?: Date): OrderModificationDraft | null;
function beginOrderModification(storage: Storage, order: IndividualOrder): OrderModificationDraft;
function writeOrderModification(storage: Storage, draft: OrderModificationDraft): void;
function endOrderModification(storage: Storage, id: string): void;
function OrderModificationScreen(props: { api: IndividualApi; draft: OrderModificationDraft; view: "menu" | "cart" | "checkout" | "all"; preferencesApi?: FoodPreferencesApi; refreshVersion?: number; blocked?: boolean; onExit: (orderId?: string) => void }): ReactNode;
```

Il draft contiene solo nuove righe. begin preserva byte per byte pizzaos.individual-cart.v1, rifiuta transizioni se esiste un checkout da recuperare o una diversa modifica. read rifiuta dati malformati/scaduti senza rinnovare la durata. write copia solo composizione valida e rifiuta una sessione di modifica cancellata o sostituita. end cancella solo l’id corrispondente e non tocca il carrello standard. Chiave pubblica per l’integrazione browser: pizzaos.order-modification.v1.

OrderModificationScreen rilegge sessione/ordine/catalogo, usa gli snapshot inviati esclusivamente in lettura e permette callback di modifica solo sulle nuove righe. Annulla chiama end e onExit(), successo autorevole chiama end e onExit(orderId). Rifiuto del servizio non cancella il draft. Menu/carrello/checkout sono /ordina, /ordina/carrello, /ordina/checkout. La composizione monta questa modalità prima delle schermate standard.

Test possono importare le funzioni dall’entry pubblico ../features/individual-ordering e montare la schermata con port finti tipizzati. Le label di pagamento restano «Verifica totale aggiunta», «Da aggiungere», «Nuovo totale ordine», «Conferma aggiunta … in contanti», «Recupera pagamento aggiunta». «Annulla modifica ordine» è il controllo di uscita richiesto.
