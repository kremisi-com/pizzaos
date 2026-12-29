# Copia selettiva tra ambienti dal SuperAdmin

## Requisiti e accettazione indipendente (critica)

F26, Pizzerie. Il SuperAdmin sceglie una sede, la destinazione e i gruppi da copiare.
La conferma mostra origine, destinazione, nome e contenuti. La sede sorgente rimane
invariata. La copia è indipendente e non può accettare ordini reali al termine.
Nessuna registrazione, conversione di abbonamento, attivazione o pubblicazione implicita.

- Sorgente con bozza diversa dal pubblicato. Solo menu e prezzi pubblicati, foto,
  promozioni, orari e capacità, zone di consegna, logo e colori selezionati.
  Foto e promozioni richiedono il menu. Senza foto escludere anche quelle delle offerte.
- Nessun trasferimento di scorte, deroghe, clienti, contatti, accessi, storico,
  ordini, incassi, credenziali, indirizzo o sottodominio.
- ID coincidenti tra ambienti, utente senza permessi, revoca dopo anteprima o
  destinazione indisponibile non devono provocare sovrascritture o copie parziali.
- Variare un prezzo selezionato o un media dopo l'anteprima richiede nuova verifica.
  Un errore sull'ultima immagine lascia la destinazione senza copia.
- Due invii della stessa operazione creano una sola copia. Perdita della risposta
  dopo commit e sorgente indisponibile devono consentire il recupero della ricevuta
  dalla destinazione. Cambiare sede durante la richiesta non mostra il successo
  nella sede successiva.

## Contratto pubblico comune

Il servizio checkout-api verifica i permessi SuperAdmin in ciascun ambiente.
Anteprima e conferma identificano esplicitamente sorgente, ambiente destinatario
e sei scelte booleane obbligatorie senza null. La conferma è vincolata al contenuto
selezionato, all'attore, alla revisione e all'identificativo univoco di richiesta.
La destinazione registra insieme copia, nuovi identificativi, media e ricevuta.
Una richiesta diversa con la stessa chiave fallisce. In caso di risposta incerta
il pannello conserva le scelte, legge l'esito prima di riprovare con la medesima
chiave e non sostituisce la revisione in conflitto. Ignora letture tardive.

## Progettazione interna in corso

Riutilizzare le regole di selezione di Duplica sede. La conversione commerciale
ha effetti diversi, tra cui il collegamento al titolare. Mantenere separati i flussi.
Il selettore ambiente non autorizza alcuna copia. Nessun accesso diretto
al database di un altro ambiente. Copertura MCP prevista solo nel pannello.

## Direzioni approvate e protocollo

Pilot verso Sandbox o Produzione, Sandbox verso Produzione. Sandbox operativa
di test per gestionale, cliente e rider. Escluso il simulatore senza API.
POST /v1/pilot/stores/:id/duplicate con destination obbligatoria per il percorso
remoto. Senza destination resta la duplicazione locale. Preview remota richiede
nome e opzioni, apply anche revision e requestId, status solo requestId oltre
alla destinazione. Il servizio ricava l'origine dal rilascio, verifica l'identità
locale e quella del SuperAdmin di destinazione. Tra servizi, messaggi firmati
legati a coppia, revisione di rilascio, operazione e tempo. La destinazione
rilegge la proiezione autorizzata prima del commit, controlla i digest delle
immagini e salva tutto nella transazione PostgreSQL della nuova sede.
Se mancano collegamenti o identità verificata nessuna scrittura. Nessun
collegamento automatico a un titolare. I tre ruoli richiedono poi configurazione
e accessi propri della sede, come per Duplica sede.
