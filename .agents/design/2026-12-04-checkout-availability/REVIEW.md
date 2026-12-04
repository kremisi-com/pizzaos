# Verifica della correzione disponibilità

## Comportamento approvato e implementato

Il servizio riporta i conflitti di disponibilità per riga; il checkout individuale propone riduzioni esplicite e riverifica dopo il clic. Le disponibilità condivise restano alternative scelte dal cliente. Snapshot superati e tentativi economici incerti non consentono correzioni. Nessuna modifica alle scorte, nessuna migrazione e nessuna nuova scrittura server. Il carrello, il checkout di gruppo e i rimborsi mantengono le proprie responsabilità.

## Evidenze locali

- Autore test indipendente secondo REQUIREMENTS/CONTRACT_DESIGN: prima esecuzione con 7 test UI rossi per le azioni mancanti; versione finale 23/23 contratti verdi (7 servizio, 16 client/trasporto), inclusi due casi con aggiornamenti da altra scheda.
- Suite completa client: 562 test passati; servizio: 1.518 test passati con PostgreSQL 18 locale dedicato e zero skip; dominio: 156 test passati. La prima esecuzione del servizio aveva trovato il database spento e poi uno schema incompleto: preparato un cluster locale isolato, applicato lo schema del repository e creato il ruolo limitato richiesto dalle fixture prima della suite completa riuscita.
- Prova browser con servizio HTTP e stato fixture reali, 390×844: richiesta di 3 unità con 1 disponibile -> 409 con dettaglio -> **Rimuovi 2 Pizza** -> draft di 1 unità conservando la nota -> nuovo preventivo -> conferma abilitata -> un solo invio dopo clic esplicito. Screenshot locale `.codex/evidence/checkout-availability-mobile.png` ispezionato.
- Suite browser iniziale: 15/17. Lo scenario nuovo condivideva involontariamente le scorte già impegnate dagli scenari precedenti: isolata la sua risorsa nella fixture, senza modifiche al runtime. Riesecuzione checkout 7/7; il caso intermittente di navigazione/stile del carrello passa nella riesecuzione isolata (1/1). Gli altri 9 scenari carrello erano già passati.
- Lint client/servizio/dominio, typecheck client/servizio/dominio e controllo architetturale passati prima delle modifiche parallele ai rimborsi. Build servizio riuscita. Build finale client riuscita su copia HEAD con i soli file della richiesta, perché nel checkout condiviso sono comparse modifiche parallele ai rimborsi di gruppo con errori di compilazione intermedi; tali file non appartengono a questo intervento.

## Limiti dell'evidenza

Queste sono verifiche locali con provider fixture. Nessun nuovo ordine, pagamento o cambio scorte online è stato eseguito. Commit/push non equivalgono a una prova del rilascio o del checkout sul telefono di Andrea. Il checkout gruppo non espone le nuove azioni individuali.
