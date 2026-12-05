# Riesame dei caricamenti client — 5 dicembre 2026

## Comportamento e ownership

La composizione possiede un coordinatore per ogni applicazione browser, condiviso da shell e tema. Memorizza soltanto sessione, elenco sedi, catalogo per sede e contesto gruppo per sede. Deduplica letture equivalenti e anticipa il catalogo appena la sede è validata, in parallelo al controllo autorevole della modalità carrello. Le feature continuano a ricevere port pubblici; il dominio e il servizio restano proprietari di prezzi, permessi, stock, pagamenti e mutazioni.

Le navigazioni interne principali usano il router Next e riutilizzano snapshot completi validi. La riconciliazione ordinaria in background conserva il contesto già verificato della stessa epoca e i controlli utilizzabili, senza interrompere draft e pagamento. Contesto iniziale mancante, cambio sede, marker carrello/gruppo cambiati, errore e nuova epoca richiedono invece una verifica bloccante. Una sessione nota ma invalidata viene verificata prima di delegare letture protette e scritture; un cambio identità interrompe l’intento precedente prima del port. Un cambio di identità o permessi ritira gli snapshot della precedente epoca. Revisioni realtime uguali vengono riconosciute per uguaglianza, senza ordinarle; invalidazioni durante una lettura richiedono una nuova risposta prima di considerare fresca la risorsa. Errori tecnici non diventano dati vuoti e consentono retry.

Una verifica automatica equivalente conserva il preventivo già verificato; errori correnti e vere invalidazioni lo ritirano. La verifica automatica non compete con un comando esplicito in corso: le invalidazioni reali accodano una sola rilettura al termine. La verifica economica finale rimane autorevole.

Le quote economiche e tutte le scritture attraversano il servizio senza cache, deduplica o retry automatici. Rimangono attivi i recuperi dei tentativi esistenti, i prezzi congelati dei contributi pagati e la validazione finale del servizio. Durante una scrittura gruppo le invalidazioni sono riconciliate dopo il risultato, senza ripetere il comando. Le risposte tardive non possono applicarsi a un'altra epoca, sede, gruppo o schermata smontata.

Andrea ha approvato la CTA senza cifra finché manca un importo autorevole, l'icona account visibile e disabilitata durante la verifica iniziale, e la precedenza della sede ricordata in assenza di draft valido. Il dominio limita sempre le sedi ammissibili. Il loader da 115 px già approvato in un'altra task è preservato.

## Requisiti e prove

| Requisito | Evidenza locale pertinente |
|---|---|
| Letture condivise, retry, vuoto distinto da errore | `ordering-data.contract.test.ts`: 64 casi indipendenti attraverso l'API pubblica |
| Invalidazione, risposte tardive, account e autorizzazioni | Stessa suite: generazioni, reset, attore/permessi/superadmin, logout, 401/403, topic e revisioni |
| Mutazioni e quote autorevoli | Stessa suite: pass-through delle scritture e quote, nessuna deduplica/retry |
| Account/importo sconosciuti, selezione sede e ripristino caldo | `ordering-loading-states.contract.test.tsx`: 8 casi |
| Gruppo durante scrittura, cambio risorsa e catalogo sospeso | `group-loading-concurrency.contract.test.tsx`: 5 casi |
| Scrittura risolta dopo unmount e marker sostituiti da una nuova schermata | 4 casi aggiunti in `individual-payment-live-update.contract.test.tsx` e `persistent-group.test.tsx` |
| Documento/draft preservati e errore del contesto recuperabile | `tests/e2e/client-loading.spec.ts`: navigazione reale Next e retry con risposta 503 |
| Pagamenti in corso, 3DS simulato, recovery, modifica e gruppo | Suite contrattuali esistenti e gate operativo completo; non equivalgono a un pagamento provider online |

Gli 88 nuovi casi contrattuali sono stati redatti da un agente separato senza accesso all'implementazione, secondo la skill SDD. Due test admin preesistenti sono stati corretti dopo fallimenti osservati nel gate globale: attesa del focus asincrono in `menu-autosave.test.tsx` e nuova lettura del controllo corrente dopo autosalvataggio in `ingredient-preparation-ui.contract.test.tsx`. Nessuna modifica runtime admin e nessuna asserzione rimossa.

Le trace browser hanno distinto lo scroll della navigazione da quello provocato dal clic quantità su desktop: il clic scorreva a 294 px e il resize manteneva un'ancora a 212 px. Non è stato aggiunto un reset dello scroll nell'app. `individual-cart.spec.ts` stabilisce l'inizio pagina prima della verifica del dock, come la prova multiviewport esistente, mantenendo il controllo che il clic del dock non sposti la pagina. La sottoscrizione pubblica del tema viene sincronizzata dopo quella degli ordini cliente: `realtime.spec.ts` avvia la finestra senza richieste dopo entrambe le baseline e il completamento delle letture. Restano le asserzioni di assenza di GET durante sette secondi di quiete e assenza di vecchio polling.

Il controllo browser coupon ha inoltre rilevato testo inserito presto e cancellato dall'effetto iniziale del pannello. L'inizializzazione dello stato non ripete più il reset della stessa selezione; cambi espliciti di sede/selezione continuano a riallineare il campo. La feature promozioni mantiene il proprio port pubblico e le quote restano autorevoli nel servizio.
`promotion-input-initialization.contract.test.tsx` verifica l'input prima degli effetti passivi, la prima risposta wallet differita, il payload normalizzato di Applica e i cambi selezione/sede.

Il blocco del contesto è propagato anche ai controlli disabilitabili di menu, personalizzazioni, carrello e checkout. Il solo `inert` dell'antenato non costituiva uno stato coerente per un dialog nativo già aperto o per input automatici molto precoci: una conferma locale poteva chiudere il dialog mentre il guard del draft rifiutava la modifica. Il dialog ora conserva le scelte e il comando resta disabilitato fino al recupero; campi sicuri Stripe rimangono montati.

Un input locale già consegnato prima del cambio a pending viene conservato nel draft, mantenendo i controlli di generazione/gruppo/transizione e montaggio; i comandi economici continuano a richiedere il contesto pronto. Il dialog di rimborso conserva il trigger esplicito e restituisce il focus dopo il recupero del contesto senza sottrarlo a un altro controllo già scelto. La prova della scheda superata verifica ora il blocco prima dell'apertura del dialog, insieme a draft vuoto e successivo carrello vuoto; i guard della generazione restano coperti dai contratti esistenti.

Quattro casi indipendenti hanno rilevato un errore di accesso tardivo della vecchia epoca che revocava il nuovo account. La correzione distingue epoca della richiesta ed epoca corrente anche nel ramo errore: una vecchia lettura è superseded; una vecchia scrittura conserva l'errore originale e non revoca la sessione nuova. La suite completa del coordinatore comprende 64 casi, inclusi i quattro inizialmente rossi e otto casi sulla verifica della sessione invalidata.

Le trace del focus hanno isolato anche un clic mai consegnato al gestore: rendere `inert` una schermata già valida durante ogni riconciliazione annullava il gesto. Il controllo browser dedicato sospende la risposta di contesto, incrementa una quantità durante il solo focus e verifica draft e nota conservati. I cambi di modalità e le operazioni economiche restano verificati atomicamente dal servizio.

Nel checkout individuale una variazione della versione remota durante il controllo finale rende superata quella conferma anche se il valore restituito coincide: non invia e accoda la rilettura. Il guard è distinto dal riuso visivo del preventivo e dalla riconciliazione equivalente dei dati. I 33 casi checkout operativo/pagamento passano dopo aver rilevato e corretto questa regressione nel gate globale.

Nel proxy host della fixture sottodomini, il percorso terminava con asserzioni riuscite ma chiudeva il test prima delle ultime letture gruppo/catalogo. La trace registra richieste annullate alla chiusura e `Route already handled` nel proxy. Il teardown ora attende network idle prima di smontare le route; non ignora errori di rete né rimuove asserzioni. Dopo questa modifica solo di test il gate browser riprende dalla suite interessata; unitari, build e suite precedenti conservano la propria esecuzione riuscita sulla stessa versione applicativa.

## Misurazione riproducibile

Configurazione: `playwright.client-loading.config.ts`, build production locale, Chromium mobile 390×844, ospite, servizio fixture in memoria e 80 ms di latenza controllata per GET iniziali. Venti contesti browser nuovi per ciascuna sequenza menu freddo → carrello caldo → menu caldo. Baseline sul commit `2f0fe6e37e7577a4d896a3c905edd9909c4d356b`, con lo stesso loader approvato, lo stesso harness e la stessa versione Node. Il confronto finale e i campioni con tipo/chiave/fase, esito e durata di ogni lettura sono in `evidence/before.json` ed `evidence/after.json`. Entrambe le prove usano Node 25.2.1; i gate applicativi usano Node 24.22.3. La fase è una correlazione osservata nel browser, non una durata interna del servizio.

Il conteggio riguarda sessione/sedi/catalogo/contesto, includendo nel caso freddo la riconciliazione realtime iniziale; non comprende ogni richiesta dell'applicazione. Le letture dovute alla revisione realtime iniziale costituiscono invalidazioni reali, distinte dalla navigazione calda. Le osservazioni LCP/CLS/long task si fermano alla disponibilità dell'attività e non sono Core Web Vitals finali.

Queste prove isolano le dipendenze client. Non misurano il database o la rete di produzione e non dimostrano la causa dei precedenti errori wallet o dei tempi del backend.

| Scenario | Mediana prima → dopo | p95 prima → dopo | GET medie prima → dopo |
|---|---:|---:|---:|
| Menu iniziale utilizzabile | 1.094 → 589 ms | 1.165 → 683 ms | 10 → 6 |
| Carrello caldo | 922 → 140 ms | 960 → 171 ms | 9 → 0 |
| Menu caldo | 915 → 352 ms | 943 → 390 ms | 9 → 0 |

Venti campioni per scenario/versione. Nessuna lettura fallita o annullata nel confronto. Per ogni fase calda il cronometro si ferma sul contenuto utilizzabile; il conteggio attende poi la quiete di rete prima della fase successiva. Le quattro prove browser dedicate passano: misurazione, documento/draft tra link, errore 503 con retry, solo focus durante lettura sospesa. Nessuna nuova lettura sedi/catalogo nelle navigazioni calde valide.

## Gate e rilascio

La versione corretta supera lint, typecheck di tutti i dodici workspace, typecheck fixture, controlli architetturali e build completa. Vitest: 329 file e 3.591 casi passati, zero fallimenti/skip/TODO; client 84 file e 742 casi. Node 24.22.3 e PostgreSQL 18 locale dedicato. Il gate browser è completo: 29 suite (POC più 28 configurazioni operative), 148 scenari passati, zero skip/unexpected/flaky. I riepiloghi sanitizzati sono in `evidence/local-checks.json`; i quattro scenari browser dedicati ai caricamenti passano separatamente. Il rilascio autorizzato deve seguire `verify → migrate → release` di `pilot-release.yml`, pubblicando la stessa SHA su API, admin, client e landing. Le prove online saranno registrate separatamente con i loro limiti.

## Rischi residui

La cache in memoria non è una garanzia di freschezza economica: il servizio conserva l'autorità finale. Focus, riconnessione, invalidazioni realtime, accesso e scritture rendono obsolete le risorse pertinenti. La prima verifica dello storico ordini continua a bloccare un nuovo checkout, senza interrompere i recuperi già avviati. Sessioni reali, prestazioni backend e dispositivi fisici richiedono evidenze online dedicate; nessun miglioramento di questi tempi viene dedotto dal benchmark fixture.
