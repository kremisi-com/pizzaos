# T016 · Recesso per card e abbonamenti

Rischio critico per autorizzazioni, isolamento e scrittura concorrente. Approvazione di Andrea per il pilota. [Fonte ufficiale, art. 1 lett. c del d.lgs. 209/2025, art. 54-bis del Codice del consumo](https://www.gazzettaufficiale.it/atto/serie_generale/caricaArticoloDefault/originario?atto.codiceRedazionale=26G00002&atto.dataPubblicazioneGazzetta=2026-01-08&atto.tipoProvvedimento=DECRETO+LEGISLATIVO).

## Requisiti e accettazione indipendente

Il titolare autenticato trova «Recedere dal contratto qui» per card e abbonamenti acquistati, anche dopo disdetta, scadenza o uso. Nessun termine presunto. Distingue due acquisti della stessa offerta. Verifica nome, sede, contratto e canale personale, può tornare indietro. Solo «Conferma recesso» trasmette. Riceve subito una copia conservabile con dichiarazione, data e ora. La sede vede l'avviso riservato. Nessuna chiamata a pagamento, rimborso, disdetta o cancellazione. Valutazione economica alla sede.

Esempi indipendenti della review preliminare. Ospite, altro account e altra sede non possono agire o leggere per il titolare. Due invii concorrenti equivalenti producono una sola evidenza, anche dopo perdita della risposta. Dati incompatibili non sostituiscono il primo invio. Errore prima del commit senza effetti, errore di consegna recuperabile senza nuova dichiarazione. Cambio sede o sessione isola risposte tardive. Letture e operazioni concorrenti conservano dati e diritti indipendenti.

## Contratto

Checkout API, sotto /v1/pilot/stores/:id. GET customer-withdrawals per il cliente autenticato restituisce identità, nome suggerito, sede e contratti con eventuale ricevuta. GET customer-withdrawals/admin per gli stessi permessi dei piani acquistati, limitato alla sede. POST customer-membership/:membershipId/withdraw con origine verificata, expectedActorId, name, channel=profile e confirm=true obbligatori. Rifiuto di null, omissioni, extra, nome vuoto o multilinea e contratto estraneo o ancora in pagamento. La sessione determina il titolare, il nome è la firma dichiarata. La chiave naturale è cliente, sede, acquisto. Identica conferma restituisce la stessa ricevuta, nome diverso genera conflitto. Nessuna operazione in coda, modifica o eliminazione.

GET /v1/pilot/customer-withdrawal-stores elenca solo gli identificativi delle sedi con contratti del cliente autenticato. Sul sottodominio soltanto quella assegnata. Consente l'accesso anche dal profilo centrale quando il catalogo non è visibile, senza esporre offerte né altri clienti.

## Disegno interno

Un'unica transazione del repository canonico sul piano cliente verifica titolarità e contratto, aggiunge una dichiarazione immutabile con istante server e la rende disponibile a entrambe le viste. Al riacquisto si trasferisce lo storico minimo dei contratti e delle dichiarazioni. Nessun dato del provider nelle proiezioni. Nessuna ricostruzione di piani già sovrascritti prima di questa modifica. Il canale elettronico è l'area personale con consegna diretta di un file di testo salvabile fuori dall'account, nuovamente scaricabile, nessun invio esterno. Il browser non certifica il salvataggio sul dispositivo.

Durante la conferma il draft è bloccato. Dopo errore rileggere prima di consentire un nuovo invio esplicito, conservare il nome in bozza, mostrare la ricevuta esistente senza attribuirle un nome diverso. Ignorare risposte superate e separare per account e sede. Test di servizio, browser e componenti con fixture locali. Prova PostgreSQL distinta da provider e pilota.
