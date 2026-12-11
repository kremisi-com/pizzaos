# Contratto

MCP Streamable HTTP cliente: `/mcp/customer`. I tool sono `search_stores`, `get_menu`, `prepare_cart`. La risorsa non condivide lo scope operatore. La preparazione richiede `pizzaos:cart:prepare`.

`search_stores` accetta `{query?: string}` e restituisce `{stores: [{id,name,address?,url}]}`. `get_menu` accetta `{storeId}` e restituisce la sede con prodotti e fasce utilizzabili senza dati operativi privati.

`prepare_cart` accetta `{requestId: UUID, storeId, mode: "pickup" | "delivery", slotId?: string, lines}`. Ogni riga contiene identificativi del catalogo, quantità e scelte del contratto individuale. Nessun campo per indirizzo, contatti, note libere o credenziali. Il risultato contiene `{id, url, expiresAt, subtotalCents, currency: "EUR", lines}`. Il subtotale è del servizio di ordinazione. Una fascia omessa resta da scegliere sul sito. Errori MCP strutturati con `code` e `message`. Richiesta autenticazione tramite `_meta["mcp/www_authenticate"]`.

La composizione HTTP del sito legge `GET /v1/pilot/assisted-carts/:id` tramite il proxy sulla sede. Restituisce `{id, expiresAt, cart, lines, subtotalCents, currency}`; 401 richiede login e 404 indica bozza inaccessibile. Il contratto pubblico del modulo server per test della superficie è il seguente.

```ts
// services/checkout-api/src/mcp/customer/http.ts
export function registerCustomerMcp(app: FastifyInstance, options: {
  resource: string;
  issuer: string;
  verify(token: string): Promise<IndividualActor | null>;
  ordering: {
    search(query: string): Promise<AssistedStore[]>;
    menu(storeId: string): Promise<AssistedMenu>;
    prepare(actor: IndividualActor, input: PrepareAssistedCart): Promise<AssistedCartReceipt>;
  };
}): void;
```
