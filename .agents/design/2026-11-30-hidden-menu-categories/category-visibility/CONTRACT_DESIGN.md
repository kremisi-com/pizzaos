# Contratti pubblici

Firme come stub, senza implementazione:

```ts
// @pizzaos/domain
interface OrderingMenuSection {
  id: string; name: string; description?: string; productIds: string[];
  /** Assente o false: visibile. true: categoria nascosta al cliente. */
  hidden?: boolean;
}
interface IndividualProduct {
  // ...contratto esistente...
  /** Solo proiezione pubblica. false: componente non acquistabile singolarmente.
   * Non altera available né l'uso dentro Box/Menu. Assente equivale a true. */
  standaloneAvailable?: boolean;
}
```

Fonte autorevole: categorie del menu pubblicato, non la proiezione inviata dal browser. Acquisto singolo ammesso se esiste una categoria con `hidden !== true` contenente l'ID. In sedi senza menu gestito il comportamento resta invariato. `available` mantiene il significato di disponibilità commerciale/scorte per componente. Nei cataloghi pubblici il servizio può omettere il flag quando true, ma deve fornire false per componenti esclusivamente nascosti; `menu.sections` non contiene categorie hidden. I prodotti componenti rimangono in `products`, senza dosi, per risolvere Box/Menu.

API esistenti `MenuAdminApi`, `IndividualApi`, `GroupOrderingApi` invariati salvo il campo booleano della categoria. Bozza/publicazione conservano hidden; quote/checkout/additions diretti di hidden-only danno `product_unavailable`. Flag sorgente `standaloneAvailable` non accettato come configurazione. Righe già bloccate da pagamento gruppo e storico rispettano i contratti di snapshot esistenti.

Confine admin: `MenuDraftEditor({draft, storeId, ingredients, onChange, onUpload, ...})` esistente. Switch `role="switch"`, nome accessibile `Nascondi categoria <nome>`, `aria-checked=true` = nascosta, false = visibile. Uno switch fra due SVG occhio/occhio sbarrato; sinistra/destra come richiesto. Uso mouse, Space e Enter. Si trova subito dopo Modifica nome prima dei comandi di riordino. Nessun nuovo testo visibile imposto al contenuto del menu. Preview `MenuPreview` omette categorie hidden, conservando i prodotti per riferimenti interni.

Confini client invariati: `OperationalMenu`, `MenuLineEditor`, `ProductPairings`, `IndividualAdditions`, `lineIssue`. I cataloghi con flag false non offrono acquisto singolo, neppure negli abbinamenti. `lineIssue` produce un messaggio italiano per prodotto non acquistabile singolarmente. Le schede figlie di Box/Menu usano la disponibilità del componente e ignorano il divieto di vendita singola.

Per i test indipendenti è consentito leggere requisiti/contratti e test/config/fixture esistenti, non i file di implementazione della modifica. Possono creare test nuovi `hidden-menu-categories.*` nei moduli interessati usando i confini pubblici o HTTP esistenti.
