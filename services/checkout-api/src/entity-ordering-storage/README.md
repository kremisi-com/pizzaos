# Storage canonico dell'ordinazione

Il [punto zero test](../../data-zero.md) è una manutenzione amministrativa esplicita: rigenera entità, fonte congelata e proiezioni dai soli dati approvati da conservare. Non passa dal writer ordinario e non espone una nuova API applicativa.

Questo modulo possiede il caricamento selettivo e la persistenza PostgreSQL delle entità di ordinazione. L'ingresso pubblico del servizio è [`entity-ordering-repository.ts`](../entity-ordering-repository.ts); i chiamanti usano [`OrderingSelection` e `OrderingContext`](../ordering-selection.ts), senza importare questi interni. Le regole commerciali restano ai servizi ordini, gruppi e promozioni; l'adapter protegge le risorse che tali regole richiedono e rifiuta contesti incompleti.

Ordini, quote, partecipanti, ingredienti e outbox conservano ID propri e snapshot JSON economici locali. Indici, ledger e riepiloghi di riserva/capacità/benefici sono aggiornati nello stesso commit; non sono un secondo writer indipendente. Un'operazione non deduce che un'entità non esista soltanto perché non è stata caricata. Non ricostruire lo stato globale nei percorsi ordinari.

Le transazioni di scrittura acquisiscono risorse ordinate e controllo storage condiviso, rileggono e verificano il piano prima della callback, poi persistono solo le differenze locali. L'ammissione del lavoro durevole precede il commit; revisioni/grant e outbox sono atomici con il dato canonico. Nessuna chiamata Stripe, SMTP o push viene eseguita sotto questi lock. Gli observer ricevono soltanto fasi, durate e conteggi aggregati e non possono alterare l'esito.

Schema, import/confronto, controllo pausa/attivazione e materializzazione amministrativa appartengono allo stesso owner e hanno ingressi separati dal traffico ordinario. La fonte congelata e il manifest sono prove di conversione; non vengono ripristinati per eseguire le mutazioni. [Procedura operativa e recupero](../../entity-storage-cutover.md). [Contratti indipendenti](../entity-ordering.contract.test.ts), [conversione](../entity-ordering-conversion.contract.test.ts), [ciclo pausa/rollback](../entity-ordering-lifecycle.contract.test.ts).

La migrazione controlla nel catalogo la presenza delle colonne aggiuntive dei controlli e della coda push prima di eseguire `ALTER TABLE`: anche un `ADD COLUMN IF NOT EXISTS` senza modifiche richiederebbe un lock esclusivo fino al commit, bloccando le letture del servizio durante le verifiche del rilascio. Installazione e aggiornamento degli schemi precedenti restano atomici; [contratto e regressioni](../database-schema/README.md).

Le letture di identità, sottodominio, appartenenza del gruppo, orari live, gestione menu e accesso foto selezionano i soli campi richiesti. Le proiezioni parziali sono riservate alle letture con snapshot ripetibile. Il piano preliminare per accesso e salvataggio bozza usa le chiavi esplicite e l’eventuale abbonamento del cliente. Prima della callback restano obbligatorie la rilettura completa sotto lock e la verifica della copertura delle risorse. [Misura ripetibile e limiti](../benchmarks/README.md#traffico-delle-letture-e-delle-foto).

## Note degli ordini

`.github/workflows/order-notes.yml` usa il ruolo runtime ogni ora al minuto 17. Verificare su Actions l’esito e il conteggio aggregato. Il primo passaggio utile dopo 168 ore ripulisce le copie operative. Un ritardo del runner o un errore rinvia la pulizia. In caso di errore verificare migrazione, stato del writer e connettività, poi ripetere il job. Il processo riparte dagli ordini non completati dalla pulizia precedente. Gli ordini storici usano il momento della transizione registrato nel giornale analytics se coerente, altrimenti la prima osservazione dello stato finale. Le bozze offline, il sorgente storico di conversione e i backup non sono riscritti. Prima di riaprire un ripristino ripristinare anche i vincoli e rieseguire la pulizia.

Per ogni lotto di massimo dieci ordini il servizio prende il lock esclusivo su ordering_storage_control, verifica writer, sede, stato conclusivo, scadenza e assenza di sospensioni. Aggiorna documenti e versioni e registra la pulizia nello stesso commit. Non genera eventi di pagamento o comunicazioni. Dopo esito incerto leggere lo stato e ripetere solo se ancora dovuto.

Solo il gestore della piattaforma con credenziale amministrativa `PIZZAOS_MIGRATION_DATABASE_URL` sul database verificato esegue dalla radice i seguenti comandi. Sostituire SEDE e ORDINE con gli identificatori verificati. Registrare il riferimento della pratica fuori dal carrello, senza copiarne il contenuto. Leggere prima di ogni modifica e confermare con una seconda lettura, anche dopo timeout.

```sh
pnpm --filter @pizzaos/checkout-api exec tsx src/manage-note-hold.ts read SEDE ORDINE
pnpm --filter @pizzaos/checkout-api exec tsx src/manage-note-hold.ts hold SEDE ORDINE
pnpm --filter @pizzaos/checkout-api exec tsx src/manage-note-hold.ts release SEDE ORDINE "HELD_AT"
```

Aprire il vincolo prima della pulizia. Se purged è vero le note non sono recuperabili con questa procedura. Se heldAt è valorizzato il blocco è già attivo. Chiuderlo solo quando tutte le contestazioni sono risolte passando il valore esatto di heldAt letto per quella pratica. Il rilascio non riavvia le 168 ore. Le operazioni usano il medesimo lock della pulizia. Il ruolo applicativo può solo leggere i vincoli e il reset di sviluppo rifiuta vincoli aperti.

## Conservazione e cancellazione dei dati cliente

Contratto tecnico del servizio checkout-api. La manutenzione non è un’operazione HTTP, MCP o del pannello. Il comando senza autorizzazione di applicazione restituisce solo conteggi, non modifica dati né invia comunicazioni. L’applicazione usa la connessione amministrativa, mai una credenziale frontend. Non accetta timestamp di scadenza, filtri per cliente o sostituzioni di valori attesi dalla rete. Le operazioni usano il tempo di PostgreSQL in UTC. I campi assenti non sono segnali di scadenza. Nessuna riscrittura del profilo alla scadenza di un recapito di ordine.

Il lock esclusivo su ordering_storage_control serializza la manutenzione con ordini, gruppi e sospensioni. Gli interventi sulle identità richiedono anche l’esclusione di sessioni e aggiornamenti concorrenti. Confermare il commit prima di considerare un lotto eseguito. Un timeout impone una nuova lettura. Non riutilizzare esiti di simulazioni come autorizzazione o versione corrente. Non ripetere automaticamente una notifica dal recapito incerto. Nessuna cancellazione in presenza di dipendenze economiche non risolte. Gli archivi dei fornitori non sono accessibili con le credenziali del database.

`materialize` coordina la selezione. `record-reader` legge i record con la connessione del chiamante. `store-read` ricostruisce disponibilità e benefici della sede. La durata di questi lettori è limitata alla singola operazione.
