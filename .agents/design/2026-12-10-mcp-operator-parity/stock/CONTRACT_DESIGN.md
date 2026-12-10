# Contratto pubblico Magazzino

```ts
type InventorySetStockInput = {
  storeId: string;
  ingredientId: string;
  expected: number | null;
  value: number;
};
type InventorySetStockResult = {
  storeId: string;
  ingredientId: string;
  stock: number;
  requestId?: string;
};
```

Tool proposto `inventory_set_stock`. Input stretto, con tutte le proprietà obbligatorie. I valori numerici sono interi tra 0 e 100000000. `expected: null` equivale a scorta precedentemente non tracciata. ID esatti ottenuti da `store_read`. Il tool non crea ingredienti e verifica permesso, precondizione e riserve con la stessa transazione di `InventoryApi.saveInventory`. Restituisce la quantità risultante da quella transazione. `capabilities` espone l'operazione anche con gli ordini aperti per la sede autorizzata. Se la capability di servizio manca, segnala indisponibilità.

Il protocollo MCP rifiuta input fuori schema con `-32602`. Gli errori applicativi sono `invalid_input`, `forbidden`, `not_found`, `revision_conflict` per una precondizione obsoleta e `inventory_changed` per una scorta sotto riserva. Il trasporto HTTP fornisce il proprio ID di correlazione sulle risposte applicative del tool. Un esito tecnico incerto richiede rilettura; il client conserva il valore atteso originale e distingue la quantità desiderata dalla conferma della singola scrittura.
