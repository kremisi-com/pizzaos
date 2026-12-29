# T016 · Proposte private per sede

Rischio critico per identità, dati fiscali, accessi, prezzi, migrazione e incassi. Estende F20, F24 e F26. La prova inizia dalla pubblicazione riuscita per le nuove offerte private, salvo scelta di data. Una sede già pubblicata richiede data esplicita. Il listino pubblico resta invariato. Nessun modello di offerta.

## Requisiti e accettazione indipendente

* Sul telefono senza account il destinatario vede solo la propria offerta e i dati esplicitamente inclusi. Il link è una credenziale trasferibile, non dimostra i poteri del firmatario. Anteprima, recupero, lettura e stampa non producono una conferma. Una nuova versione non eredita assensi. Bozza, invito revocato, scaduto o rigenerato non consentono scritture col vecchio link.
* Il destinatario può riprendere la compilazione. Due schede con campi indipendenti conservano entrambe le modifiche, sul medesimo campo prevale una sola revisione. Risposte tardive non cambiano sede o invito. Prima di ritentare dopo esito incerto rileggere, mantenere i dati locali e segnalare conflitti. Una conferma incompleta o con dati, edizione o scadenza superati fallisce. Due conferme simultanee producono una sola prova immutabile.
* Il SuperAdmin può inviare per email, copiare il link o aprire WhatsApp, controllare le dichiarazioni, verificare la visura e associare la prova alla sola registrazione corrispondente. Una seconda sede, un collaboratore e un cambio titolare non possono riutilizzarla. Un canone attivo resta invariato.
* La prima pubblicazione riuscita fa partire la prova una volta sola. Dopo il periodo gratuito applicare eventuale sconto e poi il prezzo permanente. Nessun doppio incasso Stripe/bonifico, un ritorno dal checkout non prova il saldo. Un avviso AI è riservato e non limita il servizio. Complete resta privato.
* Distinguere verifiche locali, integrazioni effettive e atti reali. Andrea compilerà in autonomia la proposta per La Pizza Speciale. Nessuna comunicazione né incasso per la prova di sviluppo.

## Contratto

checkout-api possiede /v1/pilot/restaurant-onboarding. POST /platform/proposals riservato al SuperAdmin, POST /proposal limitato alla capacità individuale, senza sessione. Bozze e operazioni amministrative richiedono revisione osservata, creazione con ID univoco. Le modifiche anagrafiche sono patch expected/value di sole stringhe, omissione invariata, stringa vuota per cancellare, null vietato. Le conferme esplicite richiedono revisione esatta, offerta e tre documenti, qualifica e rappresentanza. Nessun prezzo, sede o istante dal firmatario. La ricevuta include edizione, copie, dichiarazioni, dati e istante del database. La verifica manuale ricontrolla titolarità, sede ed edizione prima di collegare la prova. Le azioni esterne distinguono prenotazione, esito certo ed esito incerto.

## Disegno interno

Contratto condiviso domain, persistenza Postgres nel servizio, UI italiana in Admin. Serializzare modifiche con lock per proposta e registrazione, usare il lock edizioni esistente. Segreto in frammento URL e corpo POST, fuori da query, storage browser e telemetria. Il piano privato conserva una fotografia del CMS. I documenti HTML versionati sono consultabili in contesto isolato. Anteprima locale senza comandi di scrittura del destinatario. Test di contratto e browser su dati fittizi.
