# Diagnostica backend

Owner: checkout-api. D73 e [flusso F23/F24](../../.agents/product-definition/flows/backend-observability.md). Log e monitoraggio non sostituiscono gli stati persistenti ordine/rimborso/email o un registro di audit commerciale.

## Configurazione server

| Variabile | Comportamento |
|---|---|
| `LOG_LEVEL` | info predefinito; trace/debug/info/warn/error/fatal/silent. Un valore sconosciuto usa info. |
| `PIZZAOS_ENVIRONMENT` | test/production; separare dati, credenziali e destinatari degli alert. |
| `PIZZAOS_RELEASE` | Override della versione tecnica senza spazi. Se assente o vuoto usa `VERCEL_GIT_COMMIT_SHA`, poi `local` se manca anche lo SHA. |
| `SENTRY_DSN` | Opzionale, protetta nel progetto backend e negli step durevoli. Assente: nessuna inizializzazione/invio Sentry. |
| `NODE_OPTIONS` | `--enable-source-maps` per HTTP e step; Nitro genera mappe senza contenuto sorgente. |

Nessuna configurazione passa al browser. La precedenza della release è la stessa per API e step durevoli: un override valorizzato prevale sullo SHA automatico. Il comportamento di fallback non prova che l'override sia stato rimosso dal deployment corrente; la configurazione effettiva e la relativa verifica appartengono al [registro online](online-deployment.md). Non serve un token amministrativo Sentry per inviare eventi. Il codice non crea account/progetti, non configura destinatari e non acquista piani. DSN/SDK non utilizzabili lasciano operative API e log locali: verificare la ricezione prima di dichiarare il monitoraggio attivo.

## Consultazione e triage

1. Leggere `x-request-id` negli strumenti di rete del browser oppure `requestId` nel JSON errore. Il backend genera l'ID, ignorando quello del chiamante. Gli errori generati prima di raggiungere il servizio (proxy non configurato/rete interrotta) non hanno un ID backend.
2. Cercare quell'ID nei runtime log del progetto API. Per i job cercare jobId, operation e gli ID opachi nei log dello step e nel relativo run Workflow. stdout JSON è la destinazione canonica, senza file locali da ruotare o nuova tabella errori.
3. Usare code/category/route/statusCode/environment/release e frame file/riga/colonna. I messaggi arbitrari delle eccezioni sono esclusi: non aggiungere dump di request, oggetti provider, query SQL o contenuti email.
4. `http_completed` indica status e durata; dependency usa warn, unexpected/operational error, expected info senza Sentry. Usare almeno warn per conservare i guasti delle dipendenze. Sentry mostra identificatori nei dettagli e operation/code/category nei tag; l'impronta usa operazione/codice/route/tipo/posizione, senza raggruppare per cliente/ordine.

Pagamento incerto: recuperare lo stesso tentativo. Rimborso fallito: retry operativo esistente. Email blocked: correggere configurazione/allowlist server; il dispatch rivaluta il messaggio al prossimo tentativo ammesso. Per riemettere i job bloccati dopo la correzione seguire il [bootstrap e recupero controllato](src/jobs/README.md#bootstrap-e-recupero-controllato). Nessun limite globale ai tentativi email viene introdotto. Lo stato canonico nell'admin resta autorevole anche dopo la risoluzione dell'evento tecnico.

Deduplica: massimo 1000 chiavi per processo, finestra 60s e conteggio `suppressed` alla nuova emissione. Un riavvio azzera la memoria. Richieste diverse restano distinguibili; errori ripetuti della stessa operazione seguono la finestra di deduplica. L'evizione sotto carico può consentire un'emissione anticipata: non è un rate limit globale o un audit durevole. Il runtime corrente esegue job per entità con attese e retry durevoli, senza tick globale. Per il recupero correlare `jobId`, run Workflow ed esito persistente; `worker_recovered` appartiene alla utility a timer delle fixture locali, non ai job Workflow.

## Attivazione e prova controllata

Impostare il DSN nel progetto API usato da HTTP e step durevoli e rilasciare l'artefatto verificato; un aggiornamento solo frontend non basta. Non serve un processo worker separato. Provare prima sul test con dati fittizi. Nel pannello Sentry configurare destinatari, intervallo notifiche, ambienti e conservazione prevista dal piano. Restare sulle risorse gratuite autorizzate. Queste impostazioni non sono controllate dal repository.

Prova intenzionale, senza endpoint pubblico né accesso database, dal servizio con le variabili del test caricate:

```powershell
pnpm exec tsx --env-file=.env -e 'import {createRuntimeDiagnostics} from "./src/sentry-reporter.ts"; void (async () => { const diagnostics = await createRuntimeDiagnostics(); diagnostics.report(new Error(), {operation:"monitoring_probe",code:"monitoring_probe",category:"operational"}); await diagnostics.flush(); })();'
```

Il flush best effort **non certifica consegna**. Verificare nel pannello ambiente/release, frame, assenza PII e ricezione dell'alert dal destinatario configurato; poi risolvere l'evento di prova. Se non arriva, controllare DSN, rete in uscita, filtri/quota e release senza stampare credenziali. Registrare data, commit, ambiente ed esito solo dopo la prova effettiva.

Il 20 novembre 2026 è stato creato il progetto `kremisi/pizzaos-backend` e verificato un errore attraverso il vero ingresso HTTP locale e il normale SDK: [PIZZAOS-BACKEND-1](https://kremisi.sentry.io/issues/162614072/), con requestId correlato e frame TypeScript leggibili. Il DSN locale è in `.env.sentry.local`, ignorato da Git, da caricare esplicitamente insieme alle altre variabili del servizio. [Evidenza e limiti](../../.agents/design/2026-11-20-backend-observability/SENTRY_VERIFICATION.md).

Nel verbale del 20 novembre la regola `PizzaOS backend: nuovi errori e regressioni` (1519285), email al team Kremisi ogni 30 minuti, è scattata e l'issue di prova è stata risolta. Il blocco Neon Free e il relativo [piano di ripristino](../../.agents/archive/2026-11-20-restore-test-after-quota.md) sono storici: il [verbale del 23 novembre](online-deployment.md#ripristino-e-collaudo-del-23-novembre-2026) registra il passaggio a Launch, la pubblicazione del backend e il collaudo del worker allora in uso, poi fermato. Queste prove attestano quelle versioni, non il runtime corrente a job durevoli. [Stato ultimo registrato](online-deployment.md), [runbook corrente](pilot-operations.md). Andrea conferma di ricevere regolarmente le email. Restano da verificare retention, correlazione sui proxy del rilascio corrente e [prova di intervento con consultazione dei log](pilot-operations.md#t021-e-t022). Sentry aggiunge geo dell'ingestione anche quando IP e identificativi utente sono nulli: distinguerla dai dati applicativi filtrati. D16/D31 restano distinte da questa integrazione.

Gli errori Auth.js conservano soltanto il tipo pubblico riconosciuto, la fase a insieme chiuso (`auth_phase`) e la causa `cause.err` sanitizzata. I tag `auth_error_type` e `auth_phase` facilitano la ricerca anche quando le righe del bundle cambiano. L’impronta per errori Auth.js riconosciuti usa tipo, fase, codice e causa sanitizzata, mentre gli errori ignoti conservano la discriminazione per frame. URL, query, cookie, messaggi e argomenti Auth.js non vengono registrati.

Il rifiuto `UnknownAction` di un GET su `signin/google` o `signin/nodemailer` è registrato come evento informativo `auth_signin_method_not_allowed`. I form usano POST con CSRF e il redirect Auth.js del GET resta invariato. Altri errori o percorsi non sono esclusi da Sentry.
