# Contratti pubblici della verifica effetti

Factory `createOrderingRuntimeRepository(pool:Pool,admission:DurableAdmission):OrderingRepository` da `ordering-runtime-repository.ts`: stessa composizione di HTTP, job e manutenzione, con ammissione prima delle revisioni/grant finali. DurableAdmission è il contratto pubblico già esistente in jobs/contract (admit attemptId/visibilityDeadline→runId). I servizi si compongono con le factory pubbliche di commerce-storage; provider/SMTP sono iniettati e non effettuano rete reale nei test.

I metodi pubblici di OrderingService, PromotionsService, OperationalEmailService, DeliveryService, GroupOrderingService restano il comportamento atteso. Leggibili solo firme pubbliche, dominio e README/flow corrente, non implementazione o INTERNAL_DESIGN. Fixture/setup usa schema.sql pubblico, entityOrderingSchemaSql, convert/activate, bootstrapRuntimeState(...applytrue,admissionfake) secondo commerce contract. I test possono usare beforeCommit di createEntityOrderingRepository per causare rollback deliberato dopo projectRealtimeChanges.

Export da realtime/repository.ts:

```
entityRealtimeSchemaSql: string;
seedEntityRealtimeState(connection: PoolClient,state: OrderingState): Promise<void>;
reconcileEntityRealtimeState(connection: PoolClient,state: OrderingState): Promise<{revisions:number;grants:number}>;
isEntityRealtimeStateInitialized(connection: PoolClient): Promise<boolean>;
projectRealtimeChanges(connection: PoolClient,{before:OrderingState,after:OrderingState}): Promise<void>;
```

Connessione già in transazione; nessun commit autonomo. Seed/reconcile richiedono fotografia amministrativa completa e lock manutenzione, non sono ingressi HTTP. Project ordinario riceve contesto locale prodotto dal nuovo writer: non inventare draft parziali nei test.

Tabelle pubbliche di segnale restano realtime_revisions(scope_kind,scope_id,topic,revision,value_hash) e realtime_grants(subject_kind,subject_id,scope_kind,scope_id,topic); solo scope/topic/revision arrivano al browser. Le tabelle sorgenti possono essere osservate via DDL pubblico, senza dipendere da hash interni. I test confrontano revisioni/grant pubblici, no-op e atomicità, non struttura privata delle contribuzioni.

`bootstrapRuntimeState(pool,{apply,environment:'test',admission?,now?})` conserva firma/report corrente. Si può impostare una revisione pubblica a7 come baseline di fixture e verificare che seed/reconcile non la resetti o incrementi senza cambiamento osservabile.

Planner pubblico `planRuntimeJobs(snapshot,now,queues?)` mantiene chiavi economiche e distingue metadata di appartenenza coda da claim/retry. Per verificare il lavoro durevole attraverso servizi si possono leggere runtime_jobs(key,kind,entity_id,related_id,fingerprint,generation,status) dal DDL pubblico. No modifica delle modalità storage tramite SQL interno.

Webhook pubblico `createTargetedStripeWebhook({pool,repository,service,groups,environment:'test'})` accetta un VerifiedStripeEvent già verificato dal caller sulla firma; i test usano eventi sintetici e non attestano firma Stripe reale. Anche qui chiamate provider ripetute con chiave identica non equivalgono a più incassi/rimborsi.
`nFixture legacy di migrazione pubblica: `createAcceptanceSnapshot()` da benchmarks/acceptance-fixture.ts (preesistente) è ammessa nei test indipendenti. Contiene 5000 email sent e contatore storico 5000. Dopo conversione i servizi devono mostrare i medesimi ID in ordine prima dei nuovi eventi, senza perdita o duplicati; i campi interni non diventano contratto runtime.

## Recupero dei run precedenti al cambio writer

`bootstrapRuntimeState` aggiunge opzione pubblica `recoverExistingRuns?: true` (default assente). È manutenzione esplicita: richiede storage entities e scritture sospese, anche in dry-run. Flag CLI `--recover-existing-runs` utilizzabile con o senza `--apply`; ammissione World obbligatoria solo con apply. Si può usare soltanto dopo drain verificato dei vecchi run nel runbook.

Oltre ai job mancanti/cambiati/bloccati/obsoleti già previsti, ri-ammette i job ancora pianificati con stato pending o running, anche se fingerprint invariato. Incrementa generazione, assegna nuovo dispatch/run e azzera il precedente run_id tramite il normale contratto di ammissione. Non riapre job terminali che il dominio non pianifica più; non modifica chiavi economiche/provider né chiavi idempotenti. I vecchi runner osservano generazione/dispatch superati e non possono finalizzare il nuovo tentativo. Non sostituisce il drain di passi provider già in esecuzione.

Esempio: gruppo aperto con job pending generazione1/fingerprint invariato → bootstrap normale jobs0; con recupero, dry jobs1 senza modifiche; apply riuscito generazione2 e un nuovo dispatcher ammesso. Se l'ammissione fallisce: rollback di generazione/dispatch/revisioni/grant, vecchio job intatto, writer ancora sospeso. Recupero richiesto senza pausa → errore prima dell'ammissione e nessuna modifica. Report pubblico conserva i campi esistenti jobs/admissions/kinds e conteggia i job effettivamente da ri-ammettere.
