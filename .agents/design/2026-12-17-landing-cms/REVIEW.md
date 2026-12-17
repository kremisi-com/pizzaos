# Verifica della landing, CMS e registrazione

Base f3c9030e, rischio critico. Il catalogo applica le decisioni commerciali del lancio, i limiti di attivazione operativa sono nel [flusso F21](../../product-definition/flows/landing-cms.md). L'implementazione della domanda, la creazione manuale degli ordini e l'assegnazione automatica dei rider sono lavori separati.

## Riscontri locali

- Chromium a 390 e 1340 px con build della landing. Verificati Hero, simulazione pizza, catalogo, attribuzione e lista d'attesa con acquisizione simulata. Percorso POC sui due host con pass e blocco delle operazioni reali superato. Test dedicati della landing e build Next riusciti.
- Chromium a 390 e 1280 px con API amministrativa simulata e anteprima su seconda origine. Provati salvataggio, variante D, navigazione e anteprima. I test del pannello coprono anche conflitti, risposta incerta e ripristino.
- PostgreSQL 18 locale. Prova end-to-end con Next in modalità produzione e Fastify sul loopback, origine amministrativa e credenziale derivata. Identità del super admin simulata nel banco di prova. Salvataggio senza pubblicazione invisibile, pubblicazione visibile e doppio invio Complete con un solo contatto. Test HTTP per permessi, revisione, metriche, immagini e pagine.
- Dati di prova su database isolato. Dopo aver classificato le nuove tabelle, la procedura di pulizia conserva anche il CMS. Le 25 prove mirate su cinque file sono passate. Vedi anche [canone](billing/VERIFICATION.md).
- Controlli di architettura e contratto PostgreSQL, TypeScript ed ESLint dei 14 workspace superati. Node locale 25.2.1, runtime richiesto 24. Il primo tentativo pilota in parallelo ha avuto errori di navigazione e attesa. La ripetizione di pnpm e2e:pilot è riuscita con 8 + 2 casi.
- La suite generale in parallelo con altri carichi ha registrato timeout e problemi di schema. I risultati dei controlli mirati non sostituiscono il gate di integrazione. Non attestati provider esterni, pubblicazione online, visibilità effettiva dei dati in analytics o dispositivi fisici.

## Riesame indipendente

Il riesame della pagina e del CMS ha individuato fallback di prezzo obsoleto, attribuzione del catalogo, visibilità dei contenuti, disallineamento anteprima, gestione delle risposte incerte e paginazione. Corretti e riesaminati. Caso aggiuntivo della pubblicazione senza sezioni gestito accettando anche una lista vuota.

Il riesame finanziario ha individuato incassi durante proroghe lunghe, eventi fuori ordine, controllo del prezzo statico superfluo, proroga durante checkout e validazione del corpo prima della normalizzazione. Corretti con casi di regressione e riesame separato. Aggiunto anche il controllo di duplicazione sullo stesso indirizzo dal percorso di registrazione precedente.

## Attività prima dell’apertura commerciale

Completare i diritti e i consumi nei rispettivi servizi, la gestione del passaggio fra piani Stripe dopo la conversione, le regole di recupero ed export e la verifica delle disponibilità effettive prima dell'apertura commerciale. In particolare la voce ordini al telefono e al banco è programmata per il lancio in Essential. Il piano operativo della domanda ne possiede la realizzazione. Nessun aggiornamento dello stato di produzione o del foglio di confronto sulla sola base di prove locali.
## Riscontro sulla PR 19

Il [primo controllo GitHub](https://github.com/kremisi-com/pizzaos/actions/runs/49952121221) su 15f665d4 ha superato i gate e le build. Web 1953 test e 10 percorsi pilota superati. API 2286 superati, 14 saltati nelle integrazioni di piattaforma e telemetria warehouse. Nel database locale mancava il ruolo limitato. Ripetendo il controllo con il ruolo predisposto come in CI, 62 verifiche di schema su 63 sono riuscite. Il controllo della migrazione ripetuta oltrepassa localmente la finestra di due secondi, superata in CI. Interrotte le esecuzioni locali estese superate dalla verifica sulla revisione pubblicata.

CodeQL ha rilevato un limite mancante nella fixture Fastify delle credenziali della landing. La fixture usa ora il plugin di limitazione e una prova del rifiuto 429 con lo stesso indirizzo. I casi validi e negati usano origini di rete distinte. Otto test CMS superati localmente, insieme a lint mirato e typecheck del servizio. Nessuna modifica alle route applicative in questa correzione.
