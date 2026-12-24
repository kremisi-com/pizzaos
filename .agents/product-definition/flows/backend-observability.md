# Errori backend e diagnostica tecnica — F23/F24

Decisione D73. Attori: cliente/operatore che riceve un errore, responsabile tecnico che consulta log e Sentry. Owner: checkout-api per errori/diagnostica e stati persistenti; le app inoltrano la risposta e conservano i flussi di recupero. La configurazione commerciale resta nell'admin; logger, credenziali Sentry e release sono configurazione server.

## Percorso e risultato

Nel collaudo il referente della sede gestisce clienti, stop, riapertura e
rimborsi. Andrea segue gli avvisi tecnici via email durante il servizio.
Un esito incerto impone la riconciliazione prima di ogni nuovo tentativo.
Seguire la [procedura T023](../../../services/checkout-api/pilot-operations.md#t023).
Prima dell'uso reale confermare ruoli, sostituti e copertura con la sede.

Ogni richiesta riceve un identificatore nuovo generato dal servizio, restituito in `x-request-id` e nel payload errore `{code,message,requestId}`. Il proxy delle app conserva l'header. Il responsabile usa quell'ID per correlare log, release e ambiente. Il cliente riceve messaggi italiani sicuri. Il codice additivo `internal_error` indica HTTP 500; dipendenze temporaneamente indisponibili danno 503 `service_unavailable`. Gli errori previsti conservano i codici esistenti e non producono segnalazioni tecniche a Sentry.

La diagnostica contiene codici, operazioni, route template, identificatori opachi e posizioni di codice sanitizzate. Esclude body, query, header, contatti, token, credenziali e messaggi arbitrari degli errori. Gli errori recuperati restano registrabili anche se l'API restituisce successo o stato pending. I retry non autorizzano nuovi ordini o addebiti. Rimborsi falliti ed email bloccate/in retry restano nei pannelli operativi esistenti, secondo [ordinazione](customer-ordering-and-payment.md) e [email](operational-emails.md).

## Alternative e casi limite

- Errori simultanei su route diverse durante una migrazione: correlare timestamp, release, requestId e fase CI prima di attribuirli alle singole funzionalità. Le letture canoniche passano dal controllo storage. Gli aggiornamenti in tempo reale e l'avvio della generazione delle immagini possono condividere anche una lettura dell'onboarding dei ristoranti. Ripetere un `ALTER TABLE` su una colonna già presente può bloccare queste letture fino al commit. La migrazione evita i lock esclusivi per le colonne già installate del controllo storage, della coda push e dell'onboarding e continua ad aggiornare atomicamente gli schemi precedenti. Regressioni di concorrenza in `services/checkout-api/src/database-schema.contract.test.ts`; il [runbook](../../../services/checkout-api/pilot-operations.md#rilascio-coordinato-con-github-actions) distingue prove locali e collaudo del rilascio.

- Guasto Stripe con esito incerto: preservare prenotazioni/idempotenza e recuperare lo stesso tentativo; log con ordine e operazione, nessun client secret.
- Webhook con firma errata: 400 senza elaborazione; errore dopo firma valida: 500/503, così il provider può ritentare.
- SMTP fallisce: stato retrying/bloccato nell'admin e diagnostica senza destinatario o contenuto; nessun blocco dell'ordine, nessun nuovo limite ai tentativi.
- Job ripete un errore: prima emissione immediata, poi massimo una per minuto per chiave/processo con numero delle ripetizioni soppresse; richieste HTTP diverse restano distinguibili. La deduplica non è un audit durevole.
- Ammissione Workflow fallita o incerta:503 e rollback, senza ordine/intento orfano committato. Un dispatcher già avviato per una transazione abortita termina senza effetti; errori di lettura del database si ritentano.
- Inizializzazione fallita: chiudere il pool; un job ricrea il runtime al retry successivo. Non si avviano timer globali. [Contratti e verifiche dei job](../../../services/checkout-api/src/jobs/README.md).
- Reporter o sink guasto: non interrompere flussi. Errore fatale del processo: diagnostica, flush limitato e terminazione; il processo non continua in stato incerto.
- DSN assente: solo log locali/piattaforma. DSN presente: invio opt-in di eventi sanitizzati; niente auto raccolta di richieste o breadcrumb. API e step durevoli tentano flush limitato.

## Attivazione e verifica

Il rilascio del pilota su main passa da GitHub Actions con verifica schema obbligatoria e migrazione per il percorso completo. Owner del DDL e dei privilegi: checkout-api. Un errore annulla il DDL non committato e blocca staging/promozione; il controllo indipendente non ripara lo schema e usa privilegi runtime. La credenziale amministrativa resta nello step CI dedicato. Le nuove candidate devono avere la stessa SHA e restare senza domini fino al completamento dei controlli. Nei rilasci mirati gli altri deployment devono coincidere con il registro verificato per ID, SHA e tentativo. Ogni divergenza blocca il rilascio. Risposte incerte e guasti durante le promozioni richiedono lettura degli stati, senza retry ciechi. [Percorso, precondizioni e recupero](../../../services/checkout-api/pilot-operations.md#rilascio-coordinato-con-github-actions), [contratto e test schema](../../../services/checkout-api/src/database-schema/README.md), [test pipeline](../../../scripts/pilot-release.test.mjs). Configurazione segreti e successo del primo run cloud devono essere registrati separatamente dalle prove locali.

Approvato: D73. Implementazione e prove locali sono registrate nel [riesame SDD](../../design/2026-11-20-backend-observability/REVIEW.md). Test pertinenti: [diagnostica](../../../services/checkout-api/src/diagnostics.acceptance.test.ts), [HTTP](../../../services/checkout-api/src/diagnostics-http.acceptance.test.ts), [proxy](../../../tests/individual-proxy.test.ts) e suite servizio ordini/email/worker.

Il 20 novembre 2026 il progetto Sentry `kremisi/pizzaos-backend` ha ricevuto un errore intenzionale generato dall'ingresso HTTP locale. Correlazione e frame TypeScript sono stati verificati. L'alert per nuovi errori o regressioni è scattato e la prova è stata risolta. [Verbale Sentry](../../design/2026-11-20-backend-observability/SENTRY_VERIFICATION.md).

Il 23 novembre, dopo il passaggio Neon da Free a Launch, il backend con DSN e release configurati è stato pubblicato sul pilota test. `x-request-id` è stato osservato sulle risposte dirette del servizio. Le risposte 200 del proxy client pubblicato non lo espongono ancora. Il worker del nuovo deploy ha gestito un ordine completo ed è stato riportato a zero a fine prova. [Registro del ripristino](../../../services/checkout-api/online-deployment.md#ripristino-e-collaudo-del-23-novembre-2026).

Il servizio riduce e misura in locale i byte trasferiti per lo snapshot degli ordini. L'operatore tecnico può ripetere il confronto prima/dopo su PostgreSQL dedicato. Il conteggio locale comprende avvii a caldo in quiete e con scritture; dopo migrazione e ripristino si misura il consumo effettivo del pilota nell'Overview Neon. Una cache già popolata richiede comunque la verifica nel database, quindi un database indisponibile continua a passare dal percorso degli errori di dipendenza. [Misura locale](../../design/2026-11-20-snapshot-traffic/REVIEW.md), [runbook corrente del pilota](../../../services/checkout-api/pilot-operations.md).

Le due finestre comparabili del 30 novembre, rilette dopo ingestione il 1 dicembre, misurano Neon 1114→909 CU-secondi e 83.784.867→24.153.408 byte; Fluid Memory Vercel dei tre progetti operativi 19,4→0,23 GB-ore visualizzate. [Contatori, hash e limiti](../../design/2026-11-30-neon-realtime/evidence/cost-comparison.json). Gli header di correlazione dei proxy sono verificati nella candidata corretta; Andrea, referente tecnico, conferma il recapito abituale delle email. Restano da verificare retention, metadati geo e [gestione dell’incidente T021/T022](../../../services/checkout-api/pilot-operations.md#t021-e-t022). I log di hosting e i run degli step durevoli si consultano sul progetto API, senza processo worker separato. Sentry è il pannello tecnico. La [procedura operativa](../../../services/checkout-api/observability.md) descrive configurazione e prova. D16/D31, backup/ripristino e readiness commerciale restano aperte.

Il 1 dicembre, sulla candidata `1107bf4`, health e sessioni anonime dei proxy client/admin/rider rispondono 200 con `x-request-id`. L'override storico della release è rimosso e il deploy usa il fallback Git SHA già previsto; altre variabili e DSN invariati. [Prova di configurazione e versione](../../design/2026-11-30-neon-realtime/REVIEW.md). Questo riscontro chiude la verifica degli header dei proxy su quella versione, senza attestare un nuovo recapito alert o la sua retention.

## Sentry nel pilota

Il solo heartbeat locale già operativo legge error e fatal di kremisi/pizzaos-backend
in test ogni circa 30 minuti. A PC spento non esegue controlli. Riprendere
dall'ultimo evento con sovrapposizione di due ore e raggruppare per causa prima
di cercare PR aperte e integrate. Non ripubblicare eventi identici. La frequenza
mostrata riguarda le due ore precedenti all'osservazione. Valori mancanti restano
ignoti. Una release riuscita non prova il percorso né l'assenza di regressioni.

Vedere [contratto, esclusioni e revoca](../../design/2026-12-21-sentry/design.md).
Consultare [la procedura](../../../scripts/coordinator/README.md) per autorizzazioni
e recupero. Test locali in agent-runs.contract.test.ts, sentry.test.tsx e
scripts/sentry-gate.test.mjs. Verifiche online distinte dalla copertura locale.

Gli errori di autenticazione riconosciuti conservano tipo Auth.js, fase normalizzata e causa interna sanitizzata. Il raggruppamento è stabile tra release per questa identità diagnostica, senza includere percorso libero, cookie, account o messaggi. Gli errori di tipo ignoto mantengono il raggruppamento per frame. Le prove locali sono nei test diagnostics e sentry-reporter; il collaudo del pilota resta distinto.

Le richieste GET ai due endpoint POST di avvio accesso Google/Nodemailer che Auth.js rifiuta con `UnknownAction` producono una diagnostica informativa, conservando la risposta 302. Altri tipi di errore e altri percorsi non sono esclusi. La prova locale usa Auth.js reale senza contattare i provider.
