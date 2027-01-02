# T024 · Superfici pubbliche

Rischio critico per la separazione fra ambienti e sessioni.

## Requisiti e prove indipendenti

Sui quattro ingressi definitivi devono essere raggiungibili sito CMS, registrazione, accesso gestore e rider e ordini delle sole sedi pubblicate. Zero sedi è valido. Il dominio generico non può ripiegare sulle demo. Nessun cookie demo precedente, invito o pass deve abilitare la simulazione. La presenza di ambienti misti, host impropri o binding parziali deve bloccare la richiesta prima di inoltrare segreti. Provare anche un origin Pilot dedicato e l'assenza di modifiche al profilo Pilot a due ingressi e alla Sandbox.

## Contratto

Il profilo pubblico richiede target e ambiente production, PIZZAOS_PRODUCTION_MODE=public e API https://api.pizzaos.app. Le superfici www, admin, rider e client sono su pizzaos.app. Le sedi usano un solo livello e le regole del dominio. Il Pilot dedicato usa target pilot e ambiente test, PIZZAOS_PILOT_ALIASES=dedicated, host e API sotto pilot.pizzaos.app. Rigettare indirizzi estranei anche se forniti tramite header inoltrati. CMS con credenziale autonoma e origine Admin. Il titolare della pubblicazione resta il servizio. Nessuna nuova mutazione o decisione su pagamenti, permessi, dati o impostazioni CMS. Non effettuare retry automatici. In caso di binding incerti non promuovere il rilascio, ripristinare insieme configurazione e versione verificate.

## Disegno interno

Le verifiche precedono i proxy, i percorsi middleware e la scelta della sessione. La landing separa le destinazioni di registrazione e contenuti dai pass. Verifiche HTTP di sola lettura riportano il profilo e la revisione senza segreti. La revisione indipendente, specialistica e la prova integrata dei rilasci spettano al coordinatore del ramo.

## Passaggio di dominio e gestione dispositivo

Con incassi sospesi il browser non deve avere chiavi Stripe. Il nuovo profilo esclude gli analytics del Pilot e usa dati di recupero con prefisso distinto senza cancellare quelli storici. La landing conserva il POC su Pilot dedicato. Ogni richiesta di configurazione push in Produzione verifica prima la chiave del browser contro la chiave VAPID del servizio. Una sottoscrizione non riconosciuta non può essere inoltrata. Soltanto su attivazione esplicita, la sottoscrizione precedente può essere rinnovata sul browser. In caso di esito incerto rileggere configurazione e stato locale prima della nuova iscrizione. API, autorizzazioni e semantica delle iscrizioni appartengono ancora al servizio. Nessun nuovo strumento MCP, il controllo GET del rilascio è tecnico e non esegue mutazioni.

## POC pubblico

Il titolare del salvataggio è il CMS di Produzione. Lo stesso requestId identifica il contatto in caso di risposta incerta. In assenza di conferma HTTP 200 con ok vero non emettere pass. Il solo POST del modulo POC validato dalla landing www può restituire, dopo la conferma, i pass per i due host .pilot. Un errore di firma non consente di ripiegare sulle chiavi del Pilot. Riprovare dal form con lo stesso identificativo. Il contatto FAQ non rilascia pass. Credenziali, contenuti CMS e lista contatti restano distinti. Provare firma, origine, scadenza, assenza di dati personali, risposta incerta e assenza di chiavi.
