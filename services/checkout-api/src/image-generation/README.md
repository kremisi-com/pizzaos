# Generazione immagini del menu

Il modulo possiede richieste, ammissione al worker, stato e integrazione OpenAI Images. Il contesto del prodotto e l’autorizzazione arrivano dai callback pubblici di `contract.ts`; le immagini restano nel deposito privato della sede. La generazione non modifica il prodotto: restituisce un’anteprima che l’admin applica con il salvataggio della bozza o con una modifica puntuale del menu pubblicato. Il valore `published:<menuId>` nel campo `draftId` indica la pubblicazione corrente e mantiene separato il recupero delle anteprime.

`createImageGenerationService` espone avvio idempotente, recupero, ultima richiesta e worker. L’avvio serializza identificativo e prodotto con advisory lock PostgreSQL, ammette il workflow prima del commit e conserva uno snapshot del prompt. Un identificativo riutilizzato con input differenti fallisce; una richiesta attiva sullo stesso prodotto impedisce una seconda generazione. Il worker attende brevemente una riga non ancora visibile, poi acquisisce una sola volta lo stato `queued` tramite aggiornamento condizionale.

La preparazione del contesto canonico e la validazione della foto avvengono prima di acquisire la connessione della transazione: i callback possono usare lo stesso pool limitato senza esaurirlo per attese annidate. Una lettura preliminare recupera le richieste già persistite anche se il prodotto non esiste più o il provider è disabilitato. La transazione ricontrolla sempre l’identificativo sotto lock prima dell’inserimento; anche un errore di preparazione ricontrolla un eventuale commit concorrente.

Il provider usa una sola chiamata Images, senza fallback o retry. Errori di rete dopo il possibile invio producono `uncertain`; anche una richiesta attiva da oltre dieci minuti viene esposta come incerta. Un nuovo avvio esplicito può superare la richiesta scaduta con un nuovo identificativo. Nessuna riconciliazione riavvia automaticamente una chiamata potenzialmente fatturata. Una chiave assente impedisce nuovi avvii senza impedire l’avvio del backend o la lettura delle richieste precedenti.

L’acquisizione del worker ritira atomicamente anche una richiesta rimasta in coda per almeno dieci minuti: diventa `uncertain` senza invio al provider, preservando lo stato già esposto dalle letture.

I DTO escludono prompt, attore, credenziali e byte. Il workflow registra soltanto l’identificativo opaco; il risultato WebP viene validato e limitato a 2 MiB. Il salvataggio dei media e quello dello stato sono separati: una perdita di processo può lasciare un media non applicato, ma non autorizza un nuovo invio al provider.

Il registro del consumo AI riceve l’identificativo della generazione, sede, azione e modello prima dell’invio. I contatori OpenAI validi vengono registrati prima di decodificare la foto. Una risposta persa può lasciare una misurazione sconosciuta. La migrazione installa il registro e la data di attivazione, conservata alle applicazioni successive.

Verifiche locali: contratto PostgreSQL in `generation.contract.test.ts`, TypeScript e lint del servizio. Le verifiche locali non costituiscono evidenza di generazione o deploy online.
