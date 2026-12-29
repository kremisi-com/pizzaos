# Accesso cliente e documenti PizzaOS

Parte del [profilo cliente](customer-profile.md#informative-clienti) e del [checkout](customer-ordering-and-payment.md). Decisioni 24–26 di T016. [Requisiti e contratto](../../design/2026-12-29-t016-accesso/design.md).

## Registrazione e rinnovo

Google e il link email verificano l’identità. La dichiarazione di maggiore età precede l’accesso. Alla prima registrazione cliente, anche arrivando da un assistente, completare separatamente l’accettazione dei [termini](/apps/client/app/termini/page.tsx) e la presa visione dell’informativa PizzaOS. Le caselle partono vuote. Nessuna delle due modifica le preferenze promozionali. L’autenticazione, un collegamento OAuth o un pagamento non costituiscono una dichiarazione.

Le identità cliente pregresse non ricevono prove retroattive. Una modifica sostanziale richiede il rinnovo del solo atto interessato prima di un nuovo ordine o di una nuova quota. Il profilo permette di confermare anche al di fuori del checkout. Storico, ordini aperti, recupero di pagamenti, profilo e informative restano accessibili. Il carrello si conserva e dopo il rinnovo occorre confermare l’ordine con un’azione distinta. Dopo una risposta incerta la pagina verifica lo stato prima di ritentare la dichiarazione.

## Documenti e sede

Il checkout singolo e quello dell’organizzatore mostrano il PDF della sede in evidenza, senza casella di accettazione. Solo l’identificativo verificato in [dominio](../../../packages/domain/src/individual-ordering.ts) associa un documento. Per una sede senza associazione resta il PDF generale. Nessuna deduzione da nomi, indirizzi o testo digitato. I documenti pubblici si aprono in una nuova scheda senza referrer.

ChatGPT (Dot) può preparare un carrello dopo l’autorizzazione del cliente. Conferma e pagamento avvengono sul sito della sede. Il flusso separato Muse mantiene i permessi puntuali. Il preventivo include l’informativa generale, quella locale se associata e il collegamento al profilo. Se mancano prove, il cliente le rende personalmente sul sito e deve autorizzare nuovamente l’invio. Nessun tool registra le dichiarazioni.

## Evidenze e pubblicazione

Per una variazione sostanziale incrementare la revisione del documento interessato in [customer-documents.ts](../../../services/checkout-api/src/customer-documents.ts) insieme alla pubblicazione del contenuto nel percorso corrente. Conservare il riferimento alla revisione Git pubblicata. Non riutilizzare identificativi di revisioni precedenti per contenuti diversi. Le modifiche editoriali senza impatto sostanziale non richiedono rinnovo.

Il servizio registra nel database account, atto, versione e istante server. Il primo inserimento prevale e le prove precedenti restano fino alla cancellazione dell’account. Nessun dato di carta o indirizzo aggiunto al registro. Una versione superata, un’identità diversa o un atto mancante impediscono il salvataggio. Il controllo dei nuovi ordini avviene nel servizio canonico dopo la ricerca di un tentativo già registrato. Una conferma fatta in un’altra scheda non autorizza automaticamente un ordine.

## Verifica

Le prove locali riguardano il contratto Auth.js con PostgreSQL, i servizi di acquisto e gruppo, i permessi MCP, il completamento cliente e il checkout mobile. Il test browser usa sessione e salvataggio simulati. Le prove del provider Google, dei pagamenti reali e della pubblicazione online restano distinte.
