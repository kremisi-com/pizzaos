# Profilo account cliente

Le modifiche telefono consumano la [prova SMS/WhatsApp](../phone-verification/README.md) approvata tramite `phoneVerificationId`, nella medesima transazione del profilo. Numeri invariati e contatti legacy non richiedono un nuovo codice. Una prova assente, scaduta, già consumata o relativa a candidato/account/baseline differenti annulla l'intero comando, inclusi gli altri dati personali. Il vecchio numero resta valido fino alla conferma riuscita.

Owner server di nome, nascita confermata e rubrica fiscale. `CustomerProfileApi` di `@pizzaos/domain` restituisce `CustomerAccountProfile`; non è il modello demo omonimo storico. Le route sono `GET/PATCH /v1/pilot/customer-profile`.

Ogni modifica contiene expected/value per i soli campi intenzionali. Omissione conserva; null elimina i campi facoltativi. Confronti fiscali indipendenti dall'ordine delle chiavi. Un replay già applicato è innocuo; un valore atteso obsoleto dà `revision_conflict` e non salva gli altri campi del comando. Nascita completa facoltativa con prima conferma esplicita, poi correzione operatore autorizzato per relazione alla sede e audit. `onBirthDateChanged` consente il recupero immediato dei benefici compleanno dopo il commit.

PostgreSQL conserva nome in `users.name` e telefono in `customer_ordering_contacts`, nella stessa transazione con il profilo e l'audit. Il lock account è condiviso con il completamento telefono; gli ordini storici non sono aggiornati. `accessMethods` riflette account Google collegati e la disponibilità email esplicitamente fornita dalla composizione. Le revisioni `customer/access` cambiano atomicamente con il profilo e non contengono dati personali.

La correzione assistita ricontrolla permessi e relazione nel commit PostgreSQL: lock condiviso sulla risorsa canonica `ordering-access` della sede e sul consenso cliente/sede. La revoca concorrente dell'operatore o dell'unica relazione impedisce la correzione, anche dopo una precedente lettura autorizzata. La composizione fornisce `superadminEmails` al repository; l'assenza non concede privilegi. Il PUT telefono operativo riceve `expectedPhone` per impedire a un completamento login tardivo di sovrascrivere una modifica del profilo.

Schema additivo `customerProfileSchemaSql`, applicato dalla migrazione esplicita. Repository in memoria solo per test. Rubrica fiscale privata/azienda soltanto salvata: nessuna emissione, richiesta fattura o integrazione fiscale.

Verifiche: nove casi di accettazione indipendenti in `../customer-profile.acceptance.test.ts`; persistenza, conflitti tra pool, nome Auth.js, contatto condiviso, audit e invalidazioni in `../customer-engagement/postgres.test.ts`. Le prove usano schemi isolati nel solo database PostgreSQL locale `pizzaos_individual_test`; non attestano un rilascio o provider online.
