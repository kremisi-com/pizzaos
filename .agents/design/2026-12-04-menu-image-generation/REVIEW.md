# Riesame della generazione delle foto del catalogo

## Perimetro implementato

Avvio operatore da dati salvati o foto privata, palette della sede e default condiviso PizzaOS, una generazione rapida in background per prodotto, recupero dell'ultima anteprima e applicazione esplicita nella bozza. Pubblicazione separata. Il provider usa Images generation/edit con `gpt-image-2.6-flare`, qualità low e formato quadrato; nessun retry a pagamento o fallback automatico.

Il servizio possiede richieste persistenti e claim worker. Idempotenza e ammissione sono nella transazione di creazione; il salvataggio della bozza conserva il proprio controllo di revisione. Risposte perse si riconciliano sullo stesso identificativo; esiti incerti e completamenti tardivi non autorizzano un secondo invio automatico. I media non associati restano privati e un crash può lasciare un media orfano: nessuna nuova policy di retention è introdotta.

## Verifiche locali eseguite

- 20 test indipendenti PostgreSQL/HTTP: due istanze, idempotenza, admission fallita, privacy, snapshot, replay, timeout, risultato tardivo, coda scaduta senza chiamata provider e letture con pool condiviso limitato a due connessioni. 15 test UI: caricamento riferimento, recupero/polling, cambio prodotto, foto cambiata, risposta persa, riconciliazione e correzione di un rifiuto certo. I casi pool/coda scaduta nascono dal riesame del codice; le correzioni erano già presenti alla prima esecuzione dei nuovi test, quindi non viene dichiarato un RED storico per quei casi.
- 8 test provider con trasporto simulato; 4 test sul contesto canonico e sulla palette. Nessuna chiamata OpenAI reale in queste suite.
- Suite admin completa: 413 test passati nella prima esecuzione. Due casi successivi, verificati separatamente, portano il totale corrente a 415: correzione di rifiuto certo e applicazione alla combinazione Pizza custom conservando le regole.
- Typecheck e lint admin/backend, confini architetturali e build admin/backend superati, ripetuti sui file finali dopo le correzioni. Gate integrato: 288 file e 2.990 test superati senza skip. Dopo la correzione della fixture gruppi, il proseguimento delle suite ha superato tutti i 138 scenari delle 28 configurazioni browser (POC e 27 operative), senza skip o retry automatici. Il comando iniziale resta registrato come interrotto: il completamento browser è una seconda esecuzione esplicita, non un exit0 retroattivo del primo comando. Il successivo run mirato finale ha superato 55 test e comprende i quattro casi aggiunti dopo la raccolta del gate (rifiuto certo, Pizza custom, pool limitato e coda scaduta). Lint e typecheck espliciti dei file browser modificati superati.
- Browser locale desktop/mobile: generazione simulata, reload, recupero anteprima, applicazione tramite servizio reale della fixture e verifica del pubblicato invariato. Un caso passato; screenshot mobile ispezionato. Non certifica il provider OpenAI o Workflow cloud.

Il primo lancio backend con parallelismo predefinito è stato interrotto dopo timeout in suite pesanti preesistenti; il gate documentato usa `--no-file-parallelism`. I test indipendenti della funzione sono passati prima e dopo le correzioni.

Il primo `pnpm verify:web` ha superato unit test e build ma si è fermato sulla suite gruppi: gli scenari condividevano budget/stato, due helper lasciavano la pagina prima della conferma d'ingresso e il controllo della presenza admin selezionava il testo nascosto di un'opzione anziché la riga corrente. La correzione riguarda soltanto isolamento/attese/selettori dei test e riusa il reset protetto della fixture loopback; nessuna modifica alle regole o ai limiti del servizio. Suite gruppi e browser successivi vengono rieseguiti separatamente, conservando il fallimento iniziale come evidenza.

Il tester separato ha scritto i primi casi prima dell'implementazione e non ha letto INTERNAL_DESIGN o il codice della funzione. Dopo il primo RED ha letto inavvertitamente il README del modulo; i casi successivi restano derivati dal contratto pubblico e dagli esiti, ma questa limitazione dell'isolamento è registrata esplicitamente.

## Evidenza online e limiti

Verificati in lettura progetto Vercel `kremisis-projects/pizzaos-api`, root `services/checkout-api`, branch di produzione `main`, runtime Node24 e presenza di `OPENAI_API_KEY` come Secret in Production. Il 4 dicembre 2026 è stata applicata la sola migrazione additiva al database `pizzaos_test` sul target diretto del pilota: tabella e indici installati, permessi effettivi SELECT/INSERT/UPDATE e assenza DELETE per `pizzaos_test_app`, lettura confermata con la connessione applicativa. Nessuna modifica al catalogo o allo storico. Il primo tentativo è stato annullato interamente perché l'owner non può eseguire SET ROLE sull'app; la verifica è stata eseguita poi con la connessione app separata, senza espandere membership. Il nome Vercel Production identifica il pilota test, non un ambiente commerciale.

Rilasciato e verificato sugli alias il commit `a162159ab242564394a9a193148a535950a850b8`: API `dpl_GKjQZtmPfTGAuqFYsnYbncRLMBF9` e admin/rider `dpl_HwtmjiXvmHJ42fwRk8yMcCjPGEQo`, entrambi Ready sulla stessa SHA. La verifica riguarda queste superfici; non attesta un nuovo collaudo di client e landing.

Dal browser autenticato su `admin.pizzaos.app`, bozza esistente La Pizza Speciale, prodotto Coca-Cola, eseguite due chiamate reali OpenAI attraverso API e Workflow cloud:

| Sorgente | Richiesta | Avvio → completamento UTC | Media privato |
|---|---|---|---|
| Dati del prodotto | `12f8ef67-35d3-46e0-b607-ad764cb8f234` | 15:28:06.110 → 15:28:13.947 | WebP, 74.874 byte |
| Foto attuale | `99e87e62-140b-44e4-bb86-61f6b38b19e7` | 15:29:05.648 → 15:29:14.332 | WebP, 110.278 byte |

Entrambe risultano `succeeded` nel database autorevole e le due anteprime sono state renderizzate e ispezionate nella UI, con fondo/accenti coerenti con la palette e bottiglia riconoscibile. Per la prima richiesta il pannello è stato chiuso durante l'elaborazione e riaperto: anteprima recuperata senza un nuovo avvio. Per la seconda è stata selezionata la foto già presente nel prodotto. Nessun caricamento di un nuovo file nella prova cloud; tale percorso è coperto dai test locali. Nessun clic su «Usa questa immagine» o «Pubblica menu»: applicazione alla bozza e conservazione del pubblicato sono provate dalla fixture locale, non da una nuova scrittura sul menu online. Le prove hanno creato soltanto due richieste e i rispettivi media privati. Non attestano latenza garantita, qualità universale dei risultati o addebito finale del provider.

Billing OpenAI verificato in sola lettura prima delle prove: 46 USD di credito Free trial disponibile, scadenza visualizzata 8 dicembre 2026. Non sono stati acquistati crediti né modificati billing o permessi durante il collaudo.
