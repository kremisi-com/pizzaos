# Contratto pubblico

Per gli esempi ordine, status awaiting_acceptance usa acceptanceDeadline top-level; awaiting_customer non ha scadenza di accettazione. Non è richiesto supporto a snapshot malformati: lo schema persistito è convalidato dai suoi owner.

src/jobs/contract.ts: RuntimeJobKind='order'|'group-payment'|'group-checkout'|'group-settlement'|'email'; RuntimeJobSpec={key:string,kind:RuntimeJobKind,entityId:string,relatedId?:string,dueAt:string,fingerprint:string}; JobOutcome={status:'done'}|{status:'wait',nextAttemptAt:string}|{status:'blocked',code:string}. src/jobs/planner.ts export planRuntimeJobs(snapshot:Readonly<Record<string,unknown>>,now:Date):RuntimeJobSpec[]. Nessun job per snapshot vuoto; ordine pending_payment con id/storeId/customerId/reservationExpiresAt produce order job entro scadenza e primo retry30s, ordine completed senza refund/additions pendenti non produce job. acceptanceDeadline produce job al confine, awaiting_customer senza altro lavoro nessun timer. Due pianificazioni dello stesso stato al medesimo now producono stesse chiavi/fingerprint. Il fingerprint non cambia per note cosmetiche.

Repository estende createPostgresOrderingRepository(pool,options?) con hooks di transazione: beforeCommit(connection,{before:OrderingState,after:OrderingState,now:Date}):Promise<void>. Hook vede decoratori completi; errore nega COMMIT. Il root coordina realtime e jobs, non modificare questa integrazione in due agenti.

DurableAdmission={admit(attemptId:string,visibilityDeadline:string):Promise<{runId:string}>}; nessun body economico. Workflow step esegue per chiave/generazione dal DB; origine trusted non dal browser. Elaboratori mirati service.reconcile(orderId), groups.reconcileJob(kind,id,relatedId?), emails.dispatchFor(orderId,recipientHash) restituiscono JobOutcome o equivalente adattabile, senza scansione totale. Webhook firma e sandbox, ID provider mappati a sole entità pertinenti, evento duplicato idempotente.

