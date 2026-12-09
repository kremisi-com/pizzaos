# Contratto pubblico

`MenuAdminApi.updatePublished(storeId, mutation)` restituisce il `MenuWorkspace` salvato. La route è `PATCH /v1/pilot/stores/:id/menu-admin/published`. Il tool `menu_update_published` aggiunge `storeId` allo stesso contratto ed è disponibile agli operatori della sede anche con ordini aperti.

```ts
interface PublishedMenuMutation {
  menuId: string;
  changes: PublishedMenuFieldChange[];
}

interface PublishedMenuFieldChange {
  path: string[];
  expected?: MenuFieldValue;
  value?: MenuFieldValue;
  order?: true;
}
```

Il valore è JSON. Un campo fuori da `changes` si conserva. Con `expected` omesso si richiede che il campo sia assente, con `value` omesso si rimuove un campo cancellabile. `null` è un valore esplicito. Un percorso attraversa le proprietà per nome e gli elementi delle collezioni per ID stabile. Per esempio `["pizzaCatalog", "tastes", "margherita", "priceCents"]` accetta `expected: 800, value: 1000`. La proiezione della pizza viene generata dalla sorgente. Con `order: true`, `expected` e `value` contengono l'ordine degli ID della collezione, rispettivamente prima e dopo l'intera modifica.

Il servizio verifica permessi, menu attivo, campi attesi, riferimenti, prezzi e promozioni nella stessa transazione. Un menu sostituito o un campo divergente restituisce `revision_conflict`. Una modifica non valida restituisce `invalid_input`. In presenza di una promozione incompatibile il messaggio indica la promozione da correggere o sospendere. L'ordine delle chiavi degli oggetti è irrilevante, quello degli array è significativo. Dopo una risposta incerta l'editor o Dot rilegge il workspace prima di ritentare.
