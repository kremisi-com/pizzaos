# Definizione di prodotto PizzaOS

Per una richiesta su un flusso individuare l’ID Fxx nell’[inventario](flow-inventory.md) e leggere la specifica collegata. Per lo stato complessivo consultare il [punto zero](current-state.md) e la [roadmap](roadmap.md). La tabella [Fonti e responsabilità](#fonti-e-responsabilità) indica dove aggiornare ciascuna informazione.

## Stato e verifiche

Il [punto zero](current-state.md) distingue capacità operative, demo, verifiche locali e ultimo stato online registrato. I riesami datati attestano soltanto gli incrementi/versioni provati. Le configurazioni commerciali modificabili restano di competenza dell'admin.

Il [registro online](../../services/checkout-api/online-deployment.md) e il [verbale del 5 novembre](../../services/checkout-api/online-client-verification.md) documentano prove sandbox. La protezione delle configurazioni obsolete è introdotta nella stabilizzazione locale del 25 novembre; il collaudo del relativo rilascio e la prova su dispositivi fisici distinti restano separati.

## Documenti correnti e archivio

Le specifiche correnti coprono [accessi](flows/identity-and-access.md), [sede](flows/store-configuration.md), [operazioni/rider](flows/operations-and-delivery.md), [analytics](flows/analytics.md) e gli altri flussi elencati nell'inventario. Il [deploy pilota](architecture/pilot-deployment.md) distingue ambienti e domini D71.

La pianificazione POC, la ricerca iniziale, la sequenza completata e il piano di ripristino superato sono nell'[archivio](../archive/README.md); le fonti correnti li sostituiscono come ingresso al prodotto. I design in `.agents/design/` restano nella loro posizione come evidenze tecniche datate. Un contratto o una schermata demo non equivalgono a una capacità implementata. Evitare copie divergenti della stessa regola.

## Gate delle decisioni

Per una funzionalità nuova o modificata, registrare la decisione sulla [copertura MCP](mcp-coverage/README.md) per i sorgenti interessati. I gate delle pull request e del rilascio verificano le decisioni della candidata.

Applicare la [regola di blocco del registro](decisions.md#regola-di-blocco-per-progressive-disclosure) alle decisioni necessarie, comprese quelle rinviate. Chiedere solo le scelte ancora irrisolte.

## Fonti e responsabilità

| Informazione | Fonte proprietaria | Quando aggiornarla |
|---|---|---|
| Scelte di prodotto e vincoli approvati | [Decisioni](decisions.md) | Quando il proprietario del prodotto conferma o cambia una scelta; conservare il contesto delle decisioni precedenti |
| Comportamento corrente, attori e casi limite | Specifica del flusso indicata nell'[inventario](flow-inventory.md) | Nella stessa modifica che cambia il comportamento; collegare le decisioni applicabili |
| Navigazione delle fonti e lacune di copertura | [Inventario](flow-inventory.md) | Quando nasce un flusso, cambia la fonte proprietaria o viene colmata/individuata una lacuna |
| Stato degli incrementi e lavoro residuo | [Roadmap](roadmap.md) | Quando cambia implementazione, verifica o perimetro residuo, con collegamento alle evidenze |
| Architettura attuale e comandi | README del modulo proprietario | Quando cambiano responsabilità, contratti, configurazione o comandi |
| Requisiti tecnici ed evidenze di un incremento datato | SDD e riesami in `../design/` | Durante quell'incremento; gli sviluppi successivi si collegano dalle fonti correnti |
| Risultati di prove e pubblicazioni online | [Verbale online](../../services/checkout-api/online-client-verification.md) e [registro deploy](../../services/checkout-api/online-deployment.md) | Dopo la prova o il rilascio effettivo, indicando data, versione, ambiente e limiti |

Le regole economiche e operative si definiscono nella fonte proprietaria e si richiamano tramite link dagli indici. Non copiarle in ogni README. Per il comportamento corrente valgono i flussi indicati nell'inventario. Le capacità demo/da definire non hanno ancora una specifica operativa completa; gli SDD conservano il contesto e le prove dei rispettivi incrementi.

In caso di disaccordo, distinguere intenzione e realtà: le decisioni approvate vincolano il prodotto; codice e test descrivono l'implementazione osservabile. Una differenza è una lacuna da segnalare e risolvere, senza trasformare automaticamente il comportamento del codice in una decisione approvata. Un vecchio riesame non attesta il funzionamento della revisione corrente.

## Manutenzione nella stessa modifica

Responsabile dell'allineamento è chi modifica il flusso, anche quando è un agente. Chi riesamina la modifica verifica questa checklist prima di considerarla completa:

1. Individuare ID Fxx, fonte proprietaria e decisioni Dxx; leggere solo il contesto coinvolto.
2. Aggiornare la specifica quando cambia il comportamento. Descrivere attore, precondizioni, percorso principale, alternative/errori e risultato atteso; indicare chi possiede dati e transizioni. Per un caso limite, precisare cosa lo provoca e cosa deve osservare l'utente.
3. Aggiungere o aggiornare i test pertinenti al comportamento e ai casi limite modificati. Collegare dalla specifica la suite che li verifica; segnalare esplicitamente gli scenari ancora senza copertura. Non serve un test che controlli solo la presenza di una frase nel documento.
4. Aggiornare dal basso i README coinvolti. Toccare inventario e roadmap solo se cambiano copertura, stato o lacune; non propagare dettagli interni a tutti gli indici.
5. Registrare i controlli realmente eseguiti e gli eventuali skip. Separare **approvato**, **implementato**, **verificato localmente** e **verificato online**, indicando versione/ambiente per le prove online. Modificare un documento non rinnova la data delle prove precedenti.
6. Rileggere il diff per contraddizioni tra le fonti coinvolte e controllare che i link locali risolvano. Prima di un rilascio, riesaminare anche le lacune della roadmap e l'applicabilità delle evidenze al rilascio.

[Il controllo delle fonti](../../tests/repository-documentation.test.ts) verifica la presenza dei README e degli entry point. Il [controllo dei collegamenti](../../tests/documentation-links.test.ts) verifica i percorsi locali e le ancore Markdown dei collegamenti inline nella documentazione corrente. In riesame verificare anche la coerenza tra decisione, specifica e codice.
