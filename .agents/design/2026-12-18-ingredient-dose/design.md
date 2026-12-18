# Dose unica per ingrediente

## Requisiti e accettazione critica

Operatore della sede in Magazzino. Con 5000 g, dose 100 g e 150 g riservati, restano circa 48 prodotti interi. Nessuna stima se manca scorta o dose. Zero con scorta esaurita e dose nota. Menu consente selezione, preparazione e rimozione. Ogni utilizzo vale una dose, rimozione zero, doppia due, anche nei figli Menu/Box. Cambiare la dose agisce senza ripubblicare sul prossimo ordine. Le riserve già accettate e gli ordini storici mantengono le quantità originarie.

## Contratto

InventoryApi.saveInventory, PUT inventory operatore autorizzato per sede. Un batch atomico nella transazione di checkout-api. IngredientChanges.productDose usa expected e value, null indica consumo ignoto, omissione preserva. Valore positivo fino a tre decimali nell'unità attesa. Cambio unità separato con revisione e senza riserve, conversione esatta. Stessa dose o unità concorrente modificata genera conflitto senza scritture parziali. Campi indipendenti preservati. La mappa reservedIngredients è solo una proiezione operatore. Il cliente non riceve quantità.

## Disegno interno

Autosave Magazzino esistente, rebase per campo, precondizioni conservate per modifiche in coda, riconciliazione tramite lettura prima di riprovare esiti incerti. Invalidazioni e risposte tardive non sostituiscono bozze o altra sede. Conferma solo a stato coerente. Disponibilità e preventivo condividono la proiezione delle ricette prima dell'aggregazione. Verifiche API, editor, concorrenza e percorsi browser.

Per dati precedenti si conta la frequenza delle dosi note nelle ricette pubblicate, contando una volta ogni extra configurato e ogni pane dedicato. A parità prevale il primo valore incontrato. Solo l’impasto per formato resta indipendente, anche sul panino. Il valore esplicito, incluso null, prevale su ogni dose storica.
