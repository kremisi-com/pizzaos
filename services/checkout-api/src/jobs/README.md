# Esecuzione automatica durevole

Questo modulo possiede la pianificazione e l'ammissione dei job per ordini, quote/gruppi ed email. Il dato economico resta nei servizi di dominio; i workflow contengono soltanto identificatori opachi e decisioni di attesa. I browser non possono avviare o completare direttamente questi job.

`planRuntimeJobs` deriva il lavoro da uno snapshot senza modificarlo. `createRuntimeJobHooks` confronta le intenzioni prima e dopo la mutazione completa e scrive generazioni e dispatcher nella stessa transazione PostgreSQL. Una mutazione che introduce lavoro futuro committa soltanto dopo la conferma del dispatcher, con budget di tre secondi. Un errore produce 503 e rollback. Il repository applica un limite di dieci secondi all'intera transazione.

Il dispatcher legge soltanto il proprio UUID di tentativo. Una transazione abortita lascia un run orfano che termina senza effetti dopo la scadenza di visibilità; un errore di connessione al database resta ritentabile. Ogni transazione ritentata usa un nuovo UUID. I job verificano la generazione prima di operare: una transizione successiva rende innocui i risvegli precedenti.

Ordini e quote ancora incerti usano retry mirati a 30 secondi, due minuti, cinque minuti e poi quindici minuti, anticipati dalle scadenze. Gruppi aperti con quote già pagate non hanno un timer. Le code email mantengono ordine per ordine/destinatario, lease e backoff preesistenti. SMTP resta at-least-once se il processo si interrompe dopo l'accettazione remota e prima del salvataggio dell'esito.

Un intent la cui cancellazione è stata confermata dal provider non genera ulteriore lavoro economico automatico: l'evidenza privata persistita sopravvive al riavvio e conserva gli identificatori di ordine e aggiunte. `cancelled/failed` senza tale conferma rimane incerto, anche nei documenti legacy. Il planner e l'esecutore applicano la stessa distinzione; eventuali altre aggiunte o rimborsi ancora pendenti mantengono attivo il solo lavoro necessario. Il recupero esplicito tramite POST autenticato può rileggere il provider: una risposta più recente non cancelled invalida la conferma privata precedente e mantiene il recupero finanziario canonico. Job, webhook e gruppi automatici non usano questa forzatura. I marker interni non producono revisioni, eventi o email dell'ordine da soli.

`createTargetedStripeWebhook` riceve soltanto eventi già verificati sulla firma originale e sull'ambiente; individua le entità coinvolte e non esegue riconciliazioni globali. Le ricevute duplicate sono innocue grazie alle chiavi economiche persistenti. Il webhook restituisce errore se il lavoro necessario non viene salvato e ammesso.

Nitro con `workflow/nitro` compila gli orchestratori e le route riservate prima del catch-all Fastify. L'adattatore di ammissione usa la forma pubblica `WorkflowMetadata`: il suo identificatore deve restare coerente con il manifest generato quando si sposta o rinomina il workflow. I run restano sul deployment iniziale; modifiche incompatibili richiedono inventario, annullamento e riemissione controllata dei run interessati.

Verifiche: contratto del planner, crash boundaries su PostgreSQL18 in `admission.test.ts`, isolamento dei gruppi e assenza di chiamate Stripe dalle letture. Le prove locali non attestano l'esecuzione o le quote del provider online.

## Bootstrap e recupero controllato

Dalla directory del servizio, `pnpm runtime:bootstrap` produce soltanto conteggi delle proiezioni e dei job da ammettere. Non modifica i dati e non inizializza il World. `pnpm runtime:bootstrap --apply` richiede ambiente e database test espliciti: allinea ACL/revisioni senza azzerare i contatori esistenti, invalida i job superati e ammette in un solo batch i job mancanti, modificati o bloccati. Il dato economico non viene riscritto. Una seconda applicazione senza cambiamenti non avvia nuovi job; dopo una configurazione corretta l'operatore può riemettere quelli bloccati.

Fuori da Vercel, l'applicazione del bootstrap richiede `WORKFLOW_VERCEL_AUTH_TOKEN`, `WORKFLOW_VERCEL_TEAM`, `WORKFLOW_VERCEL_PROJECT`, `WORKFLOW_VERCEL_ENV` e `VERCEL_DEPLOYMENT_ID` della versione destinazione. Il comando costruisce esplicitamente il World tramite l'API pubblica; il token resta nell'ambiente del processo. Non confondere l'ambiente Vercel Production del pilota con l'ambiente applicativo test e non usare come credenziale Workflow l'OIDC scaricato da env pull. Sul deployment abilitare le System Environment Variables: Workflow ha bisogno dell'ID deployment anche al build.

Solo per prove locali sono ammessi World locale, database loopback e `WORKFLOW_LOCAL_BASE_URL` loopback con server Nitro attivo. Il comando termina con errore se queste precondizioni o l'ammissione non sono soddisfatte. Le prove `bootstrap-state.test.ts` su PostgreSQL18 verificano dry-run, ripetibilità, contatori monotoni e rollback congiunto di proiezioni, ACL e job.
