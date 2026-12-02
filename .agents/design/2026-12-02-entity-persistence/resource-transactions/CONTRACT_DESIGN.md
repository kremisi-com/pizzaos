# Contratto pubblico: storage transazionale per entità

Il test agent può leggere questo documento, REQUIREMENTS e `contract.d.ts`; non implementazione o INTERNAL_DESIGN. L'entry point futuro è `services/checkout-api/src/persistence/index.ts`.

`createEntityRepository(pool, options?)` accetta un pool pg già configurato; lo schema del modulo si applica esplicitamente usando l'export `entitySchemaSql`. Non crea connessioni cloud né cambia schema automaticamente.

`canonicalEntityDocument(value: unknown): string` è il validatore/canonicalizzatore puro dello stesso formato JSON oggetto usato da put. Non invoca getter/toJSON, non modifica input e restituisce una stringa deterministica con chiavi oggetto ordinate; mantiene l'ordine degli array. Input non valido produce `invalid_entity_input`. È un export pubblico per conversione e confronto; nessun chiamante importa gli interni di validation.

Estensione risorse per integrazione canonica: `EntityResource = EntityRef | {ref: EntityRef; mode: 'shared'|'exclusive'}`. `write(resources: readonly EntityResource[], work)` accetta riferimenti semplici come esclusivi, conservando il contratto iniziale. La forma con mode ha esattamente ref/mode e ref validato. Duplicati vengono consolidati con precedenza exclusive; nessun upgrade dopo acquisizione. Risorse shared non appartengono all'insieme che autorizza scritture; put/remove richiedono exclusive. Non vengono rilasciate prima della fine della transazione. Questo consente configurazione shared e ordini/ingredienti esclusivi senza mutex sulla sede.

`read(work)` offre una fotografia coerente in sola lettura. `write(resources, work)` protegge i riferimenti dichiarati prima della callback. I risultati dei metodi e della callback sono distaccati. Nessun retry automatico di callback. Risorse duplicate vengono trattate come un insieme, l'ordine di ingresso è irrilevante. Namespace e ID sono stringhe non vuote fino a 200 caratteri senza NUL. Dimensioni presenti sono stringhe nella medesima convenzione, mai null. Limite query intero 1..1000, default 100. Il documento deve essere un oggetto JSON finito (array e primitivi sono ammessi al suo interno); sono rifiutati undefined, bigint, simboli, funzioni, Date, oggetti non plain, numeri non finiti, cicli e proprietà simboliche. Nessuna conversione silenziosa tramite JSON.stringify.

put usa esattamente le dimensioni fornite; ometterle su un'entità già presente le rimuove. L'uguaglianza del documento è strutturale, l'ordine delle chiavi oggetto non conta, quello degli array sì. read non espone put/remove. Usare un handle dopo la chiusura della sua transazione produce errore. Risorse sono lock di invarianti, non dati economici; dichiararne una non crea un'entità leggibile.

`beforeCommit` riceve soltanto modifiche effettive locali (prima/dopo e dimensioni) e la connessione della transazione; nessun hook per un no-op. Può salvare effetti SQL e attendere l'ammissione Workflow; un suo fallimento fa rollback di tutto. Non devono essere invocati invii SMTP/Stripe sotto lock. `timeoutMs` limita la transazione SQL (intero 1..10000, default 10000); l'adapter non dichiara annullata una callback JS che resta in esecuzione, ma impedisce il suo commit dopo scadenza. La gestione di callback che non terminano è responsabilità del chiamante. L'observer deve ricevere fasi senza payload.

L'observer è soltanto diagnostico: una sua eccezione non annulla la transazione e non trasforma un commit riuscito in un errore. Tutte le operazioni async dell'handle vanno awaitate dalla callback.

Se la callback termina con operazioni dell'handle ancora pendenti, l'adapter rifiuta il commit e drena le operazioni prima del rollback/rilascio della connessione: nessuna scrittura può sfuggire alla transazione ed essere eseguita in autocommit. Il codice dell'errore è `entity_transaction_pending`. Anche una callback che lancia dopo aver avviato un'operazione non awaitata annulla ogni scrittura, propagando il proprio errore.

Errori di input, scrittura senza risorsa e uso di handle chiuso espongono `code` rispettivamente `invalid_entity_input`, `entity_resource_required`, `entity_transaction_closed`. Errori callback/hook/SQL si propagano. Le firme esatte e i tipi pubblici sono nello stub allegato.

Esempi: write([order/42], tx=>tx.put({namespace:'order',id:'42'}, {status:'paid'}, {storeId:'A'})) salva solo order/42. Un secondo put equivalente non avanza versione né chiama l'hook. write([order/43], tx=>tx.put(order/42,...)) fallisce senza modifiche. Un hook che inserisce un journal e poi lancia un errore annulla journal e ordine.
