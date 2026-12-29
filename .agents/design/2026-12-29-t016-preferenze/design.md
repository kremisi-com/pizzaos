# T016 · Preferenze promozionali per sede

## Requisiti e accettazione critica

Solo il cliente autenticato con un primo ordine effettivamente completato nella sede riceve l'invito nello storico. Ordini pendenti, annullati, simulati o dell'operatore non bastano. Senza risposta l'invito resta disponibile, una risposta anche negativa lo conclude. A e B indipendenti allo stesso modo di due account. Dal profilo si può revocare ogni finalità. Offerte email, push, profilazione acquisti e compleanno partono spenti. Giorno e mese richiedono un assenso esplicito, 29/02 valido, 31/04 e anno rifiutati. La revoca elimina il dato corrente. Nessun trasferimento da profili o preferenze precedenti. Marketing autonomo PizzaOS separato e inattivo.

Un canale da solo basta per un'offerta generica. Inattività e cliente del mese richiedono anche profilazione prima di aggregare, assegnare e ammettere l'invio. Per il compleanno servono data autorizzata nella sede e un canale. Una revoca prima del claim deve impedire il relativo invio anche se già pianificato. Nessuna attivazione di provider o prova su utenti reali.

## Contratto

GET/PATCH /v1/pilot/stores/:id/customer-communications. Il servizio customer-engagement lega la sessione al cliente e la sede alla risorsa. Un PATCH applica atomicamente soltanto i campi expected/value intenzionali, più la prova versionata. L'omissione conserva, null revoca soltanto il compleanno. Versione del testo, revisione e account del form impediscono scritture da pagine superate. Campi indipendenti si compongono. Un conflitto anche dopo revoca e nuova scelta non viene ribasato. Rileggere prima di riprovare un esito incerto. Conservare la bozza, scartare risposte tardive e non trasferire scritture tra editor. Un operatore autorizzato può solo correggere il giorno e mese già concessi nella propria sede.

## Disegno interno

Documento JSONB preferences per coppia sede e account, lock del repository condiviso con i claim. Traccia delle modifiche con attore, versione, ora server e finalità senza storicizzare la data. Il servizio separa gli usi promozionali dalle push ordine e dalle richieste di recensione esistenti. Un solo editor condiviso tra storico e profilo. Controlli locali con fixture, provider simulati e PostgreSQL isolato.
