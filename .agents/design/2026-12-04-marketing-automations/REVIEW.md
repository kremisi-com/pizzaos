# Verifica coupon automatici e orari — 4 dicembre 2026

## Risultato locale

Implementati recupero inattività, coupon opzionale con richiesta recensione, tre orari per sede, registro esiti e configurazione admin. Modelli esclusivamente dai coupon di Coupon e fedeltà; nessuna modifica alle offerte store-promotions. Nuove automazioni inizialmente disattivate. [Regole correnti](../../product-definition/flows/customer-profile.md#coupon-automatici-per-inattività-e-dopo-ordine).

## Evidenze

- Test indipendenti backend: `marketing-automations.acceptance.test.ts` **56/56** e `marketing-automations.postgres.test.ts` **5/5**. Requisiti/contratti forniti al test agent senza disegno interno. RED iniziale e regressioni dei difetti di riesame prima del completamento.
- HTTP: `marketing-automations.http.test.ts` **15/15**, autenticazione, ruoli/sede, payload, omissione, retry e conflitti atomici.
- Admin: suite completa **80 file / 500 test**; successiva verifica mirata **13** test customer-marketing e **11** automazioni, incluso cambio sede e bozze accodate. Typecheck e lint passati. Build Node 24 in `.next-marketing-automations-build` passata.
- Client: typecheck e suite completa **77 file / 592 test** passati.
- Servizio: suite completa Node 24/PostgreSQL 18 locale **122 file / 1869 test**, con `--maxWorkers=2 --minWorkers=1`. Gli ultimi ritocchi di riesame sono verificati successivamente con **56** test accettazione e **19** PostgreSQL (nuovi 5, recensioni 6, engagement 8), typecheck, lint e build finali. Build Workflow: **30 step / 4 workflow**.
- Contenuto esatto selezionato per il commit, isolato dalle modifiche concorrenti: **87/87 test** (56 accettazione, 5 PostgreSQL, 15 HTTP e 11 admin), Node 24, più controllo architetturale superato.
- Browser: `pnpm exec playwright test --config playwright.customer-marketing.config.ts`, **1/1**. Creazione coupon, modello nascosto, configurazione dei due interruttori, soglia/durate/orari, persistenza dopo reload e indipendenza dalla richiesta recensione, più flussi marketing esistenti. Due tentativi iniziali hanno rilevato nomi accessibili instabili su textarea/select; corretti prima del PASS.

Il primo controllo PostgreSQL con connessione predefinita ha fallito l'autenticazione. Le prove riuscite usano il container PostgreSQL 18 locale su porta 55439, database dedicato `pizzaos_individual_test`, schemi casuali propri e credenziali caricate senza stamparle. Una prima suite completa Node 25 con parallelismo elevato ha riportato un requisito Node 24 nei benchmark e timeout sotto carico; rieseguita integralmente con Node 24 e parallelismo limitato, PASS.

## Riesame e casi limite

Verificati scadenza del modello e condizioni correnti, coupon pubblico/nascosto, beneficio riservato e a uso singolo, idoneità storica, periodi indipendenti, fallback certo e provider incerto. PostgreSQL verifica pool separati, deduplica, ordine completato prima di un claim accodato, revoca e provider fuori dai lock.

Regressioni indipendenti per risposta persa durante assegnazione prima del provider, risultati tardivi dopo lease superata, configurazione disattivata durante una scansione, consenso revocato e riattivato senza consumo del periodo, orario anticipato che risveglia lo scheduler e conserva pendenti precedenti. Compleanno: coupon subito, messaggio all'orario, pendente dopo disattivazione e salto fuori finestra. Recensione con modello invalido inviata senza coupon, motivo registrato; nuova richiesta pubblica invalidazione Marketing nello stesso commit ordine. Una regressione PostgreSQL ha verificato anche che la prima creazione della pendente incrementi la revisione, mentre il replay senza cambiamenti non lo fa.

## Limiti

L'inattività usa timestamp effettivi del journal completamenti. Record terminali storici privi di quella data non sono retrodatati da createdAt. Nessuna migrazione remota, attivazione di configurazioni, invio marketing reale o deploy eseguito. SMTP/Web Push iniettati nei test non attestano consegna fisica.

Il controllo architetturale del checkout condiviso rileva un ciclo nelle modifiche parallele non appartenenti a questo lavoro: `store-promotions/state.ts → group/group-service.ts → store-promotions/state.ts`. Il contenuto selezionato per questo commit, estratto dall’indice in una directory temporanea, supera separatamente il controllo dei confini e dei cicli; il ciclo esterno resta fuori dal commit. Stato remoto verificato alla chiusura.
