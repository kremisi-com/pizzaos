# Testing strategy

## Test layers

- Vitest covers package, model, contract, and application behavior.
- React Testing Library covers component and screen behavior through the shared `@pizzaos/testing` helpers.
- Playwright covers critical user flows, including customer ordering and group ordering.
- `scripts/check-architecture.mjs` checks import boundaries and circular dependencies.

## Determinism

Demo seeds, clocks, local persistence, and simulations must be deterministic. Tests should use explicit reset helpers and frozen or injected time rather than relying on wall-clock timing.

## Verification commands

From the repository root:

- `pnpm test`
- `pnpm test:workspaces`
- `pnpm e2e`: gli otto scenari POC dei quattro file esplicitamente selezionati; non include per errore suite con server dedicati.
- The default browser suite signs in to the POC with fixture-only demo credentials. It starts its own service on 3114, client/admin on 3001/3002 and landing on 3010, refusing unrelated existing servers. Dedicated demo-session acceptance uses 3301/3302/3304 and `.next-session-demo` build output; `PIZZAOS_BUILD_DIRECTORY` selects a separate Next output for isolated runs.
- `pnpm architecture:check`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm exec playwright test --config playwright.individual.config.ts` verifies guest cart persistence, authenticated individual checkout, and fulfillment across two real Next apps with an isolated service fixture. Identity/payment substitutions exist only in `tests/fixtures/individual-service.ts`, never in the live service entry point.
- `pnpm exec playwright test --config playwright.session-demo.config.ts` verifies email/password demo access, protected POC routes, operational API isolation, simulated card checkout without Stripe, and logout on both real Next apps. The fixture supplies only test credentials; production has no default demo password. Node demo acceptance tests assert that no database connection or query occurs during demo access.
- `pnpm exec playwright test --config playwright.group-ordering.config.ts` verifies durable group collection across separate browser identities, participant permissions, the persistent shared cart without expiry, participant payments and submission by the organizer.
- `pnpm exec playwright test --config playwright.promotions-loyalty.config.ts` verifies coupon/program configuration, individual and group discounts, points credited at completion and benefits restored on cancellation.
- `pnpm exec playwright test --config playwright.operational-emails.config.ts` verifies email failure isolation, automatic retry and the operational status shown in admin.
- `pnpm exec playwright test --config playwright.operational-domains.config.ts` verifies separate admin/rider entry points, host-local sessions and API restrictions.

The default `pnpm e2e` suite selects only POC smoke, ordering, group and reorder scenarios. Durable ordering, group collection, promotions, operational emails, domains, rider and demo-session acceptance run through their dedicated configurations. Run the configurations sequentially to avoid sharing service state or Next build output. Group, promotions and email configurations select their owning scenarios. The individual regression runs once through its own configuration in the complete gate.

Service tests run in Node; browser suites keep DOM setup. PostgreSQL/real Auth.js tests require `PIZZAOS_TEST_DATABASE_URL` whose database name is exactly `pizzaos_individual_test`, migrated with the checkout service schema. They are skipped without that explicit local-test configuration. The repository suite resets its singleton state and must not share a database with a running live pilot. Magic-link tests use a real local SMTP protocol fixture. Actual Google OAuth and Stripe/3DS require external test credentials and are reported separately from isolated boundary tests.

Use the nearest app, package, or service README for narrower commands while iterating.

## Configurazioni browser degli ordini

La [preparazione dei server](../../tests/fixtures/ordering-servers.ts) avvia il servizio isolato e due processi Next per `individual`, `pilot-extensions`, `group-ordering`, `promotions-loyalty`, `operational-emails` e `session-demo`. Ogni configurazione specifica le porte e il percorso di compilazione separato, oltre alle sole opzioni della propria prova. Il servizio individuale usa la porta predefinita 3104. Il riuso di server esistenti è disattivato. Eseguire una suite per volta, anche per evitare scritture concorrenti ai file dei tipi Next.

Confrontare prima e dopo `pnpm exec playwright test --config playwright.<nome>.config.ts --list` per controllare i casi selezionati. La raccolta da sola non esegue i percorsi browser. Il [catalogo operativo](../../tests/menu-ordering/README.md) usa un proprio progetto TypeScript e il reset della sede prima di ogni caso. Eseguire `pnpm exec playwright test --config playwright.menu-ordering.config.ts --forbid-only` senza override dei percorsi.

## Verifica del pilota

`pnpm e2e:pilot` esegue in sequenza le configurazioni Playwright `individual` e `pilot-extensions`. Installare Chromium con `pnpm exec playwright install chromium`. Usare un checkout libero da server sulle porte 3101/3102/3104 e 3401/3402/3404. Evitare modifiche simultanee alle configurazioni Next durante le prove. Il runner ripristina i file dei tipi, salva rapporti JSON in `.codex/evidence` e conserva le tracce degli errori in `.codex/test-results`. Un errore, una suite vuota, un test escluso, instabile o marcato `.only` blocca la verifica.

Il primo gruppo copre il ritiro in contanti dal carrello alla chiusura in admin e il recupero del checkout. Il secondo usa tre sessioni browser separate. Il cliente sceglie una pizza, apre il carrello e passa al checkout tramite i collegamenti della pagina. Seleziona un indirizzo di prova con ricerca simulata e invia l'ordine. L'operatore accetta, prepara e assegna lo stesso ordine e il rider gestisce un problema e completa il secondo tentativo. Si controllano anche lo stato lato cliente, l'incasso, le scorte e le vendite dopo richieste duplicate. Per ripetere solo il secondo gruppo usare `pnpm exec playwright test --config playwright.pilot-extensions.config.ts`.

Nella configurazione individuale [i casi di recupero](../../tests/e2e/individual-recovery.spec.ts) usano il servizio locale e un sostituto di Stripe nel browser. Verificano la chiusura prima della risposta, la ripresa di un’aggiunta, la comanda dopo la riconnessione dell’operatore e il rimborso simulato della demo commerciale. Per i [casi T008 e T011](../../.agents/design/2026-12-30-stripe-sandbox/design.md#collaudo-t008-e-t011) eseguire anche i test del servizio con PostgreSQL. `sandbox-operational.contract.test.ts` usa il corpo firmato con una chiave sintetica e un trasporto simulato. La prova online richiede una ricevuta Connect correlata nella Sandbox.

I tag `@pilot-pickup` e `@pilot-delivery` identificano i due percorsi obbligatori nei rispettivi rapporti. Tutti gli scenari devono riuscire al primo tentativo. Un fallimento atteso con `test.fail()` blocca comunque il rilascio. Il validatore si prova con `node --test scripts/e2e-pilot.test.mjs`.

La [verifica web](../../.github/workflows/pilot-web.yml) gira su pull request e prima della migrazione del pilota. Usa Node 24, genera i tipi Next, esegue lint e typecheck delle tre app, verifica i tipi delle fixture, esegue Vitest su app e pacchetti e avvia le due suite in Chromium. I test usano un servizio isolato con identità di prova. OAuth, OTP, Stripe, DNS, reti reali e dispositivi fisici richiedono evidenze separate. Per altre funzionalità selezionare anche le suite pertinenti. Il controllo completo rimane `pnpm verify:web`.

## Gate della candidata web

- `pnpm verify:web` richiede `PIZZAOS_TEST_DATABASE_URL` sul database locale dedicato `pizzaos_individual_test`, verifica PostgreSQL18, genera i tipi delle route delle tre app con `next typegen` anche su checkout pulito, poi esegue lint, typecheck, architettura, tutti i test unitari/integrati senza skip, build, POC e suite operative. Termina al primo errore e conserva i rapporti in `.codex/evidence/`. Non stampa la connessione database.
- `pnpm e2e:operational` esegue in sequenza le configurazioni dedicate di realtime, ordini, checkout, storico, gruppo, calendario, catalogo/ricette/pubblicazione, magazzino, scorte, promozioni, email, rider, domini, accessi/demo e identità. Ogni configurazione avvia esclusivamente i propri server. Lo [script operativo](../../scripts/e2e-operational.mjs) definisce l’elenco esatto. Le configurazioni presenti nel repository fuori da questa lista, come [delivery-tracking](../../playwright.delivery-tracking.config.ts) e [group-orders-queue](../../playwright.group-orders-queue.config.ts), richiedono un’esecuzione separata.
- La candidata integrata comprende anche le suite completate di presentazione logo, immagine header, informazioni pubbliche del locale e notifiche push, oltre alla suite POC predefinita. Il gate comprende anche telefono dopo accesso/profilo, scelta temporale del checkout, modifica ordine e palette della sede; i casi Menu/Box/pane e rimozione ingredienti passano attraverso la suite catalogo. La prova push del service worker usa Chromium completo (`pnpm exec playwright install chromium --no-shell`); non certifica il recapito tramite provider push esterni.
- `pnpm exec playwright test --config playwright.realtime.config.ts` verifica una schermata senza letture periodiche per una finestra maggiore dei vecchi intervalli e il recupero di uno stato cambiato durante un'interruzione di rete, senza reload o nuovo checkout.

L'harness `tests/fixtures/neon-realtime.ts` sostituisce soltanto il provider esterno in memoria: usa un vero WebSocket con il protocollo v3 dell'SDK Neon 0.2.2, notifica dopo il commit del repository isolato e filtra segnali per scope e grant. Nessun codice di produzione importa questo provider. Queste prove verificano browser, adapter e flussi; non certificano Neon cloud, SQL live o replica logica. La verifica del provider reale rimane separata e registra branch, versione e ambiente.

La protezione degli editor amministrativi viene verificata con testi prima del blur, salvataggi pendenti/falliti, annullamento che conserva la coda, conferma di uscita e navigazione della cronologia. Nessuna bozza amministrativa viene persistita nel browser.

Gli scenari di `tests/menu-ordering` ripristinano il servizio fixture prima di ogni test, tramite il fixture condiviso e una route disponibile solo nel server di test locale. Pubblicazioni, tipi prodotto, scorte, ordini e provider simulati di un caso non diventano le precondizioni del successivo. Il ripristino attraversa il commit del repository e aggiorna la proiezione realtime del provider fixture; il percorso browser/API di ciascuna prova resta operativo.

Una lista di test (`--list`), una build riuscita o l'avvio dei server non equivalgono all'esecuzione delle suite. Un gate con test PostgreSQL saltati non può attestare la candidata stabile.

Il gate usa solo i tipi route canonici in `.next`; le directory `.next-*` delle prove isolate non partecipano al typecheck generale. `runBrowserSuite` conserva e ripristina `tsconfig.json` e `next-env.d.ts` delle tre app anche quando il comando browser fallisce, evitando di accumulare percorsi temporanei nel checkout. I due scenari del runner si verificano con `node --test scripts/next-type-state.test.mjs`, incluso in `pnpm verify:web`. Non modificare la configurazione delle app durante il gate.

La suite individuale usa `.next-individual-e2e`, separata dalla build canonica, e un proprio output anche nel comando diretto. Nel gate ogni esecuzione browser riceve un output distinto in `.codex/test-results/<suite>-<istante>`; una suite successiva non elimina le tracce di quella precedente. I riepiloghi JSON restano in `.codex/evidence`.

## Integrazione e coda

Il workflow [Contratto MCP](../../.github/workflows/mcp-contract.yml) verifica le PR verso main e le candidate merge_group. Il controllo integration richiede il successo dei workflow riutilizzabili web (inclusa la build delle tre app) e [API](../../.github/workflows/pilot-api.yml) con PostgreSQL isolato. La base MCP è quella dell'evento. Nessun segreto di rilascio passa a questi job. Una nuova revisione annulla solo le verifiche obsolete della stessa PR. In caso di errore web conserviamo per sette giorni SHA e conteggi numerici disponibili. Le tracce complete restano locali perché possono contenere dati di sessione.

Dopo il primo squash abilitare la coda su main con controlli obbligatori di GitHub Actions, zero approvazioni umane e nessun bypass. Prima di chiudere una task verificare PR, gruppo, SHA risultante e run di rilascio. Il rilascio ripete le verifiche sullo squash prima di accedere all'ambiente Production del pilota test.

L'integrazione richiede anche il confronto delle dipendenze tra base e candidata su PR e gruppo. CodeQL e Dependabot operano separatamente. Per gli smoke sui cinque domini e la gestione delle promozioni parziali seguire la [procedura di recupero](pilot-recovery.md).

## Verifiche mirate

Per una modifica soltanto documentale i controlli in PR e in coda rimangono
invariati. Su main il classificatore della base riconosce i file Markdown
di documentazione ammessi dal diff Git completo. Con un run riuscito sulla
base esatta il job `documentation` registra il salto di migrazione e rilascio.
Non viene creata una nuova versione pubblicabile. I run manuali e i diff
incerti conservano il percorso completo. Il rilascio seguente verifica ogni
passaggio documentale, usa l'ultimo registro di una pubblicazione effettiva
e mantiene la base Git della verifica mirata. Prove in `scripts/change-scope.test.mjs`,
`scripts/pilot-history.test.mjs` e `scripts/release-registry.test.mjs`.

La CI esegue il classificatore dalla base Git, separatamente per il merge della PR, il gruppo e main. Per simulare localmente usare `node scripts/change-scope.mjs --classify <sha-base> <sha-head>` con SHA complete. Eseguire `node --test scripts/change-scope.test.mjs`. Qualunque dubbio richiede il percorso completo. Il controllo aggregato esige successo di ciascun workflow e del controllo dipendenze su PR e gruppo. La pianificazione giornaliera ripete le suite complete e il browser landing senza pubblicare.

Il percorso mirato riguarda una sola app. Nella landing include le sostituzioni consentite di valori CSS locali e priorità del confronto. Restano compatibili i due documenti del confronto e i valori attesi in landing-expected.json per lo stesso ambito, mantenendo tutte le asserzioni. In admin e client si possono sostituire solo dichiarazioni decorative nel blocco .banner del banner demo.

In showcase.tsx il classificatore confronta il sorgente completo dopo aver normalizzato esclusivamente il contenitore MotionReveal condizionale di AI o hero e gli attributi statici consentiti di MotionReveal (delay fino a 999 ms, stagger, variant). Occorre una singola nuova decisione MCP panel con impronta corrispondente. Tutti gli altri file devono essere regolari già esistenti. Selettori, nuovi blocchi CSS, import, eventi, link, logica, test eseguibili, pacchetti, configurazioni, lockfile, rinomine e variazioni miste seguono il percorso completo. Il test di regressione usa gli oggetti Git originali della PR #34 e richiede la cronologia completa.

I job mirati eseguono in parallelo build, controlli statici e browser. Mantengono lint, tipi, test unitari della superficie, tipi delle fixture, confini, prove della pipeline e Playwright con ingresso AI, movimento ridotto ed entrambi i passaggi alle demo. Non avviano PostgreSQL, migrazioni o test di ordinazione. Per isolare la prova locale impostare PIZZAOS_LANDING_TEST_BASE a una porta libera e riservare le quattro successive.

Eseguire anche `node --test scripts/verified-run.test.mjs`. Solo per un ambito mirato il gruppo può confermare i job della PR e main quelli del gruppo tramite GitHub Actions. Serve il primo tentativo recente (meno di un’ora), riuscito nello stesso repository, workflow ed evento atteso, con tutti i job riusciti e prova di base, albero e ambito nel passo di integrazione. Il gruppo verifica anche il ramo della PR e la discendenza dalla base. Su main serve lo SHA esatto del gruppo. Senza prova si rieseguono i controlli. Con base diversa dall’ultimo rilascio verificato si esegue il rilascio completo. Per il recupero consultare [il runbook](pilot-recovery.md).

Il riepilogo del rilascio misura dal momento di apertura della PR alla conferma online, includendo la coda e distinguendo il tempo dopo il merge. L’obiettivo di 2–5 minuti va verificato sui rilasci mirati reali. Il replay storico e una prova locale non misurano il tempo dei runner e del provider.

Per le PR codex/sentry-fix- eseguire anche node --test scripts/sentry-gate.test.mjs.
[Revoca e recupero](../../scripts/coordinator/README.md#sentry) per gruppi
singoli e rilasci cumulativi. Il controllo CI non usa segreti del pilota.
