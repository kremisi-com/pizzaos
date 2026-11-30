# Revisioni e autorizzazioni live

Questo modulo possiede proiezioni, grant, query autorizzate e firma Neon. Il browser riceve soltanto `scopeKind`, `scopeId`, `topic` e `revision`; recupera i dati operativi tramite le API esistenti. Credenziali PostgreSQL, contatti, query SQL e segreto di firma restano sul server.

`projection.ts` deriva hash deterministici dal risultato finale della transazione, dopo i decorator del dominio. `repository.ts` aggiorna revisioni e grant nello stesso commit dello snapshot, con query in batch e nessuna notifica dopo rollback. Le revisioni sopravvissute crescono solo quando cambia il valore osservabile; una grant rimossa elimina le righe dalla live query già aperta.

`http.ts` espone `POST /v1/pilot/realtime/subscriptions` e l'ingresso rider. Verifica origine, sessione/capability guest e massimo16scope. `customer:self` segue l'account o la capability HttpOnly; `rider:self` usa un digest della email verificata, mai la email nel metadata. I contesti futuri sono sottoscrivibili prima del primo ordine o dell'abilitazione; il predicato SQL limita comunque ogni riga ai permessi correnti. La sessione è un predicato live: logout e revoche non dipendono dal prossimo reload.

Le capability scadono dopo60secondi nell'SDK fissato; il client le rinnova10secondi prima, senza polling dei dati. Il server indica il prossimo confine di calendario/coupon quando presente; il browser programma un solo riallineamento, oltre al recupero di rete/focus. Nessuna funzione Vercel resta aperta per mantenere la connessione Neon.

Configurare insieme `NEON_REALTIME_URL` e `NEON_REALTIME_SECRET`, con PostgreSQL18, Realtime attivo e origini browser esatte. Non attivare RLS sulle tabelle della live query. Un nuovo sottodominio di ordinazione richiede anche l'aggiunta della sua origine esatta nella configurazione Neon. La pubblicazione dal pannello non concede implicitamente una wildcard.

Prima di un cutover applicare lo schema e usare `pnpm --filter @pizzaos/checkout-api runtime:bootstrap` in dry-run; `--apply` richiede l'ammissione Workflow attiva e i parametri espliciti del deployment. Il bootstrap conserva i contatori validi e riconcilia i grant; non usare una cancellazione delle revisioni per forzare un aggiornamento.

Verifiche indipendenti: `projection.contract.test.ts`, `repository.contract.test.ts`, `http.contract.test.ts`, con PostgreSQL18 dedicato. Il package browser [realtime](../../../../packages/realtime/README.md) possiede trasporto/rinnovo e le composition delle app possiedono le invalidazioni. Le prove locali e quelle con provider reale sono distinte nel [riesame SDD](../../../../.agents/design/2026-11-30-neon-realtime/REVIEW.md).
