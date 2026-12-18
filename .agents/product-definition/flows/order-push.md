# Notifiche push dell'ordine

Fonte corrente F15. La decisione approvata il 30 novembre 2026 supera il rinvio delle sole push operative in D68; SMS, WhatsApp automatico e marketing restano esclusi. [SDD](../../design/2026-11-30-order-push/design.md).

## Attivazione

L'invito appare come banner modale centrato sopra tutta l'interfaccia, inclusa la navigazione inferiore, con fondo oscurato. Focus iniziale sul primo comando, navigazione da tastiera confinata al dialogo, scorrimento della pagina bloccato e ripristino del focus alla chiusura. Escape equivale a **Non ora**. Durante la registrazione dell'iscrizione non si chiude il pannello: l'utente ne vede l'esito oppure l'errore ritentabile. La pagina di conferma resta sotto il modale; un errore push non cambia l'ordine inviato. Su schermi bassi scorre il contenuto del pannello. Questa presentazione è stata approvata il 2 dicembre 2026; consenso e regole iOS restano quelli seguenti.

L'acquirente autenticato vede, dopo l'invio riuscito individuale o l'invio finale del gruppo, «Attiva le notifiche per restare aggiornato in tempo reale sul tuo ordine», con «Ok» e «Non ora». Il banner è facoltativo e non interrompe pagamento, 3DS o recupero del tentativo. Anticipi dei partecipanti, ordini pending e invii falliti non lo attivano.

«Ok» invoca la richiesta nativa dal gesto dell'utente. Dopo consenso positivo, il client registra l'iscrizione nel servizio; soltanto la registrazione riuscita completa l'attivazione. Una richiesta chiusa permette un nuovo tentativo. Un errore di registrazione permette il retry senza ripetere il prompt se il permesso è già concesso. «Non ora» chiude per account e ordine, anche al reload; un ordine nuovo ripropone l'invito.

Il browser già iscritto non riceve un altro invito. Un permesso negato non viene richiesto nuovamente. Su browser non supportati o servizio non configurato il banner standard non compare. Su iPhone/iPad non standalone, il percorso spiega come aggiungere il sito alla schermata Home; dopo l'apertura da Home, la pagina Ordini consente di completare l'attivazione. Nomi e asset dell'app restano quelli PizzaOS esistenti.

L'iscrizione riguarda account, sede e origine del browser e vale anche per ordini futuri. Il servizio determina identità e sessione; al logout disattiva le iscrizioni di quella sessione e prima dell'invio controlla che la sessione sia ancora valida. Un altro account non eredita l'adesione applicativa. Il browser non conserva iscrizioni o credenziali in localStorage; il solo marcatore di invito gestito è stato locale non segreto.

## Ricezione e destinatari

Le notifiche vanno all'acquirente; per il gruppo all'organizzatore dell'ordine canonico. Eventi: accettato, in preparazione, pronto al ritiro, in consegna, completato, annullato, richiesta di contatto ed esito del rimborso. Nessuna push per incasso anticipato della quota, aggiornamento note o semplice revisione tecnica. Un'iscrizione nuova riceve le transizioni future, senza ricostruzione degli eventi precedenti.

Il service worker mostra il messaggio anche senza pagina aperta. Il clic apre l'ordine nella stessa origine, mantenendo i controlli di accesso. Contatti, indirizzo e note non appartengono al payload visibile. Le push affiancano stato autorevole nella pagina ed email operative; non cambiano stati, importi, riserve o pagamenti.

## Errori e confini

Transizione e outbox sono atomiche; invio esterno e retry sono job durevoli del servizio. La deduplica applicativa e il tag stabile riducono le ripetizioni, ma non promettono consegna esterna exactly-once. Un endpoint scaduto (404/410) viene disattivato; guasti temporanei e 429 hanno retry limitati. Un guasto di consegna non modifica l'ordine. Il controllo sessione impedisce nuovi invii dopo logout, senza poter ritirare una notifica già consegnata al provider.

Il contratto autenticato `/v1/pilot/push` applica isolamento dell'origine/sede, blocco demo e controllo dei dati. Le chiavi VAPID private e la persistenza appartengono al servizio. Endpoint, chiavi e contenuti non vengono registrati nei log. Endpoint arbitrari interni o con credenziali non sono accettati.

## Verifica

Requisiti e contratti indipendenti: [SDD](../../design/2026-11-30-order-push/push/REQUIREMENTS.md). Suite servizio: `services/checkout-api/src/order-push.contract.test.ts`. Browser: `pnpm exec playwright test --config playwright.order-push.config.ts`, con provider e consenso simulati, nessun invio remoto. Il [riesame](../../design/2026-11-30-order-push/REVIEW.md) registra soltanto i controlli effettivamente completati. Configurazione VAPID online, dispatch cloud e prove su dispositivi fisici Android/iPhone restano da eseguire dopo il rilascio; nessuna evidenza precedente certifica questa capability.

Il [processo tecnico](../../../services/checkout-api/README.md#conservazione-dei-dati-dei-clienti) rimuove i messaggi inviati o saltati dopo 90 giorni dallo stato terminale osservato, senza eliminare le sottoscrizioni attive né intervenire su invii in corso. Per le righe storiche si parte dalla prima osservazione.
