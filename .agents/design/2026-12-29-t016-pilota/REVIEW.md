# T016 · Verifica di integrazione

Base fe2e0ae9. [Criteri](design.md) e [obblighi ancora aperti](../../product-definition/flows/pilot-obligations.md). Le verifiche usano soggetti sintetici e provider simulati. Il rilascio del pilota di test non attesta l'apertura reale.

## Revisione

- L'esame documentale ha distinto le singole finalità dalle autorizzazioni dei canali, la bozza dell'assistente dalla conferma dell'ordine e le decisioni approvate dalle prove operative.
- La revisione specialistica ha rilevato problemi di accesso dal sottodominio, pulizia di automazioni, revoca delle preferenze, esportazione delle quote anticipate e recupero dopo risposta persa. Corretti nell'integrazione e riesaminati. Il caso del coupon non più valido libera la prenotazione senza perdere gli invii incerti.
- La revisione indipendente ha individuato il rischio di acquisto dopo cancellazione o senza registrazione e la perdita di una dichiarazione di recesso su scadenza o sostituzione del piano. I tre casi inizialmente falliti sono passati dopo le correzioni. Esteso il controllo anche a un'identità esclusivamente amministrativa.
- Al secondo esame sono emersi il cambio di account a profilo aperto e la disdetta in presenza di rimborso incerto. I revisori indipendente e specialistico hanno verificato le correzioni fino a 2e0d87d5. Aggiunta anche la prova di riconciliazione dopo la perdita della risposta del provider.
- Nella prima esecuzione remota il contratto MCP aveva due impronte superate. Rigenerate e confrontate, nessuna nuova azione esposta. CodeQL segnalava l'autorizzazione in una fixture Fastify. Applicato il limite nella fixture e verificata la risposta 429 su un gruppo separato di richieste. Riesaminare gli esiti remoti sul nuovo commit.

## Prove locali

- PostgreSQL 18 isolato. Migrazione e verifica contratto dello schema, 16 casi di autenticazione, 748 test mirati in 45 file sull'integrazione iniziale, poi riesecuzione dei sette file dell'area piani e profilo, test dei registri MCP e 20 casi di accettazione piani con l'ultimo scenario. I conteggi si sovrappongono.
- TypeScript e lint nei workspace, tipi delle fixture, architettura e copertura MCP. Generazione riproducibile dei PDF e due test delle informative.
- Browser, senza salti o retry instabili. pnpm e2e:pilot con 15 casi di ordine e 2 di estensione. Altri 18 casi tra gestione marketing, storico, promozioni, checkout e profilo, compresi registrazione mobile, ricevuta scaricabile e ritorno alla scheda con identità cambiata.

Il confronto finale con l’informativa della sede ha rilevato che lo storico per inattività superava il termine di dodici mesi. Riprodotto il difetto, bloccato l’uso anche in caso di scadenza durante la preparazione e verificati i confini con PostgreSQL. Il secondo esame indipendente e specialistico ha confermato il controllo nelle transazioni di assegnazione e invio. La riconciliazione resta separata e il coupon già emesso rimane valido.

## Consegna

Distinguere push della PR, esiti dei controlli, coda, integrazione e rilascio consultando le verifiche di [PR 89](https://github.com/kremisi-com/pizzaos/pull/89). La [scheda F24](../../product-definition/flows/pilot-obligations.md) raccoglie i riscontri necessari per chiudere T016. La revisione professionale successiva non è una condizione di chiusura.
