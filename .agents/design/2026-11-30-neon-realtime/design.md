# Neon Realtime e pilota web stabile

Approvato da Andrea il 30 novembre 2026 nella chat: pilota sandbox, tutte le capacità operative esistenti, due sedi e venti sessioni. Base bf36bff. Durante l'implementazione Andrea ha autorizzato di integrare anche le modifiche delle altre chat: logo, informazioni della sede, notifiche push ordine e attribuzione landing. Si conservano requisiti e test dei rispettivi incrementi, verificando la candidata integrata.

## Decisioni

Neon Realtime diretto dal browser, PostgreSQL 18 a Francoforte, revisioni/ACL minime relazionali atomiche e nessun payload personale nello stream. Elimina nove poller e tre SSE. Restano rinnovi capability prima dei 60s, recupero dopo rete/focus e timer al prossimo confine di calendario. Nessun fallback a polling dati. Auth.js e capability HttpOnly restano autorevoli. Package browser generico senza dominio; packages/domain possiede i tipi neutri; servizio possiede schema, autorizzazioni e firma.

Workflow5 con Nitro nello stesso Fastify, job mirati per ordine, quota/gruppo, settlement e coda email. Niente daemon o scansioni5s. Ammissione di un dispatcher per transazione prima COMMIT: 3s ammissione, transaction_timeout10s; UUID fresco a tentativo, job logici/generazioni e idempotenza economica. Start non confermato: rollback e503, anche webhook. Dispatcher orfano termina senza effetti dopo deadline di visibilità; errori DB si ritentano. Job vecchi verificano generazione. Stripe retry30s/2m/5m/15m poi15m, anticipato da webhook/deadline; email conserva backoff/ordine/lease. Non serializzare clientSecret, token, corpi ordine o destinatari nei run. SMTP resta at-least-once.

Bonifica selettiva delle configurazioni incompatibili, senza riscrivere snapshot economici acquistati. Due gruppi di scelta obsoleti osservati nel sandbox. Nomi/prezzi/contenuti correnti non si reinventano. Per contenuti normali resta il pannello; la bonifica riguarda strutture nascoste che il pannello non permette di correggere. Copia recupero durante cutover, un solo writer; produzione separata. Scale-to-zero300s. Nessun upgrade piano implicito.

Conferma chiusura/ricarica/cambio schermata o sede se dirty/saving/failed; annullare conserva coda, confermare consente uscita senza promettere completamento. Nessuna nuova bozza admin localStorage.

## Target ownership

services/checkout-api/src/realtime/ (proiezioni, ACL, SQL, autorizzazioni); src/jobs/ (intenti, ammissione, dispatch, workflow e adattatori dominio); il repository coordina entrambi prima COMMIT. packages/realtime/ possiede solo connessione/rinnovi e controller generico. packages/domain/src/updates.ts possiede scope/topic/segnali. App composition collega i port alle feature. Nitro genera route workflow prima di Fastify catch-all. Nessuna nuova app o dipendenza app-app.

## Verifica

TDD indipendente: test agent riceve soltanto REQUIREMENTS e CONTRACT_DESIGN, non codice di produzione o INTERNAL_DESIGN. Eseguire PostgreSQL18 reale senza skip, crash matrix, isolamento guest/account/sede/rider, flussi browser e provider sandbox. Baseline misurata: snapshot JSON315673byte,2sedi,8ordini,95eventi; non misura di carico. Dataset benchmark1000ordini/100gruppi/5000email,20sessioni,un'ora; p95aggiornamenti<=3s, recovery<=5s,>=90% riduzione memoria aggiornamenti UI in quiete contro baseline equivalente. Dati locali/provider/cloud distinti.

## Consegna

Audit15rilievi e config sospensione; gate completo; migrazione/bonifica ripetibili; prove e limiti nel REVIEW. Commit/push per incrementi verificati. Prima del cloud confermare destinazioni e capacità; non dedurre successo da build Ready o prove vecchie.

