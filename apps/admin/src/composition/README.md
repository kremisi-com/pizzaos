# Admin composition

This module owns the admin application shell and coordination between operational features. `AdminFrame` shares the POC sidebar, store selector placement and layout between the demo `AdminShell` and the live `IndividualOperationsShell`. Only `AdminShell` loads and persists the deterministic demo seed and runs the simulation. Operational feature behavior and UI remain in `src/features`; shared data contracts remain in packages.

`operational-host` resolves the exact server-configured admin/rider origins. `operational-page` and `operational-access` guard route rendering using authoritative service sessions without caching identity. Live routes compose `IndividualOperationsShell` or `RiderShell`; `AdminShell` remains the service-authorized demo. The same-origin proxy selects the validated host origin and restricts the rider host to auth and rider endpoints. See the [app README](../../README.md) for environment setup and domain verification.

Verify with `pnpm --filter @pizzaos/admin test`, `pnpm --filter @pizzaos/admin typecheck`, and the two-host acceptance commands in the app README.

Nel Profilo il modulo di invito spiega il ruolo dell'operatore e affianca il pulsante all'email, con ritorno a capo sugli spazi stretti. La didascalia è associata al campo per le tecnologie assistive; l'abilitazione resta di competenza del servizio.

Verifica locale degli allineamenti: Chromium a 1254, 768 e 390 px, usando il CSS dei moduli e markup rappresentativo, conferma controlli alti 46 px, bordi coincidenti su desktop e assenza di overflow sulle tre larghezze. Non è una verifica della pagina operativa online. ESLint passa sui due componenti modificati; al controllo, lint/typecheck/build completi sono bloccati dalle modifiche concorrenti alla generazione immagini menu, estranee a questo intervento. La suite admin conta 406 test riusciti e 3 falliti, tutti in `menu-image-generation.test.tsx`.

`IndividualOperationsShell` possiede la selezione sede, la coda condivisa da Dashboard, Ordini e Consegne, e gli aggiornamenti. La Dashboard usa la griglia del POC con ordini, vendite e rider della sede. `PilotOperationalPanels` collega le voci Marketing, Analytics & AI, Consegne e Integrazioni agli strumenti persistenti. Marketing riceve il catalogo della sede dalla composizione e usa il port `PromotionsApi`.

«Email operative» si trova in Integrazioni e riceve `OperationalEmailApi` da `api/operational-email-api.ts`. È una lettura del servizio, con revisioni push e aggiornamento operativo. Menu usa `MenuAdminApi` per bozze, immagini e pubblicazione. Magazzino usa `InventoryApi` per batch mirati con precondizioni sui campi; Profilo usa `StoreProfileApi`, che esclude ingredienti, prodotti e menu. `IndividualApi.saveStore` resta per la creazione.

Il salvataggio del Profilo confronta la bozza con la lettura corrente e conserva i campi indipendenti. La `configurationRevision` della rilettura resta sulla richiesta: non viene sostituita dalla versione della bozza. Un conflitto atomico del servizio mantiene form e bozza senza retry automatico. Test: `src/test/store-configuration-concurrency.test.tsx`.

`session-mode.ts` verifies demo sessions through the service. The home mounts `AdminShell` only in demo; ordinary access keeps the operational entry point. The root layout identifies the demo and offers logout; middleware prevents that session from opening persistent operations or rider routes. No operational adapter is mounted by the demo shell. See the app README for configuration and end-to-end verification.

## Navigazione e sede attiva

**Profilo → Onboarding** avvia manualmente la [guida della sede](../../../../.agents/product-definition/flows/restaurant-onboarding.md#onboarding-manuale-nel-profilo). La composizione mantiene il Profilo montato e presenta le Regole della stessa sede soltanto al secondo passo. Le invalidazioni della shell alimentano l’editor incorporato. Non vengono caricati la bacheca o una seconda copia del catalogo. Il cambio di contesto smonta la guida. Copertura in `src/test/manual-onboarding.test.tsx`.

La sidebar e le scorciatoie aggiornano il percorso `/operazioni/<sezione>` nel pilota e `/poc/<sezione>` nella demo. Le sezioni sono `dashboard`, `ordini`, `menu`, `magazzino`, `marketing`, `analytics`, `consegne`, `integrazioni` e `profilo`. `admin-navigation.ts` possiede la mappa; `use-admin-navigation.ts` sincronizza la vista con URL e cronologia. Le pagine dinamiche verificano la sezione e riusano gli ingressi con le protezioni esistenti. Percorsi sconosciuti restituiscono 404.

`IndividualOperationsShell` fornisce ad `AdminFrame` la fascia di contesto del superadmin, che occupa la riga superiore per tutta la larghezza della finestra. Il piè di pagina della sidebar operativa contiene «Ricarica sedi» ed «Esci». La sidebar può scorrere su finestre basse per mantenere raggiungibili tutte le azioni.

I link **Visualizza utilizzi** del Magazzino aprono `/operazioni/menu` in una nuova scheda con parametri `sede`, `menu`, `prodotto` e `pubblicato=1` per il pubblicato. La composizione seleziona solo sedi autorizzate e passa il riferimento al catalogo: le bozze aprono la scheda prodotto e la categoria corretta, il pubblicato resta in anteprima e porta il focus sul prodotto. Il ricaricamento conserva il riferimento; la normale navigazione dalla sidebar rimuove i parametri.

La composizione operativa salva soltanto l'ID della sede attiva nella chiave localStorage `pizzaos:admin:active-store:v1`. Al caricamento verifica l'ID contro le sedi autorizzate restituite dal servizio; se non è più disponibile usa la prima sede, oppure nessuna se l'elenco è vuoto. Lo storage non concede permessi. Se il browser lo blocca, la selezione resta utilizzabile nella sessione corrente. La demo mantiene la propria persistenza separata.

Verifica: `src/test/admin-navigation.test.tsx` copre tutte le sezioni, riapertura, cronologia, scorciatoie, selezione salvata, revoca e storage bloccato.

Il provider toast appartiene alla composizione; le feature richiedono notifiche attraverso il contratto pubblico di `features/notifications`, senza importare la composizione.

`use-pilot-updates` autorizza sottoscrizioni Neon per sede o rider tramite i proxy esistenti. Il package pubblico `@pizzaos/realtime` gestisce connessione, rinnovi e riconnessione; le feature ricevono soltanto invalidazioni. `UnsavedChangesProvider` protegge le navigazioni della shell operativa quando gli editor registrano testo non ancora salvato, una coda in corso o un errore.

Il confronto di bozza, baseline e risposta canonica ignora l’ordine delle chiavi degli oggetti a ogni profondità, conservando quello degli array. La protezione delle revisioni e il rifiuto dei conflitti reali restano attivi. Regressioni: `store-configuration-concurrency.test.tsx`.

Il Magazzino non rilegge il catalogo prima di salvare: usa i valori attesi della baseline e assume la risposta canonica del batch, preservando digitazioni successive per campo e ingrediente. Il Profilo mantiene la rilettura e il confronto revisionato dei propri campi.

La composizione protegge letture e risposte di configurazione con generazioni dell’editor ed epoch per sede. Letture iniziate prima di una scrittura non retrocedono un canonico confermato; invalidazioni durante richieste pendenti sono recuperate con una rilettura dopo la coda, senza polling. La chiusura di un editor non cambia sede, catalogo o notifiche di quello successivo. Il busy delle configurazioni è contato separatamente dalle altre operazioni. `reconcileStoreChanges` confronta solo i valori interessati dall’operazione incerta, senza sostituire le precondizioni.

La Dashboard operativa riceve anche i gruppi della coda condivisa: non monta i dettagli estesi, ma passa a **Ordini Live** il conteggio **Gruppi aperti**. Il conteggio comprende gruppi open/closed, esclude annullati/inviati e sopprime una proiezione gruppo superata quando è già disponibile il canonico inviato. La prima riga usa stretch della griglia e dei pannelli interni; **Richiede attenzione** presenta i conteggi esistenti come coppie numero/descrizione separate. Le regole e i test sono nel [flusso gruppo](../../../../.agents/product-definition/flows/group-ordering.md#sintesi-gruppi-nella-dashboard-operativa).
