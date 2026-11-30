# Contratti pubblici

Da @pizzaos/domain, dichiarazioni in [contracts.ts.stub](contracts.ts.stub):

```ts
interface StoreLogoCrop { x: number; y: number; zoom: number }
// x/y tra 0 e 1 indicano il punto di ancoraggio della finestra sul contenuto;
// .5/.5 è centro. Zoom tra 1 e 5. Default {x:.5,y:.5,zoom:1}.
interface IndividualStore {
  logoBackgroundColor?: string | null;
  logoCrop?: StoreLogoCrop | null;
}
```

- PUT sede aggiunge i due campi, con normale revisione. Colore solo #RRGGBB; crop oggetto esatto x/y/zoom, numeri finiti nei limiti. 400 invalid_input, 409 revision_conflict; nessun aggiornamento parziale. Omissione conserva; null rimuove. Sostituzione logo senza crop esplicito resetta il crop.
- Catalogo pubblico e operatore espongono questi campi. GET ordering-site li include per l'identità del dominio.
- `StoreLogo`/`StoreIdentity` client consumano i due campi. `StoreLogo` aggiunge `fit?:'contain'|'cover'` (default contain): cover riempie lo spazio del contenitore; crop configurato si applica anche nel fit contain, mantenendo il ritaglio completo. Fallimento immagine torna a PizzaOS.
- `StoreConfiguration` mantiene le props pubbliche esistenti e i callback upload/save. Nuovi controlli appartengono al Profilo delle sedi esistenti. «Colore dello sfondo», «Codice colore dello sfondo», «Ripristina colore», «Ritaglia immagine», dialog «Ritaglia immagine», slider «Zoom», comandi «Ripristina ritaglio», «Annulla», «Applica ritaglio». Area focusabile «Anteprima ritaglio logo». Picker salva subito, codice al blur, applicazione crop subito. L'upload resta indipendente e riceve File originale.

Esempio: colore #ffffff e crop {x:0,y:1,zoom:2} restano dopo reload e si applicano al client della stessa sede; PUT senza campi li conserva; sostituzione file senza crop torna al centro/zoom1, mantenendo #ffffff.
