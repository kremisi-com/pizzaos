# Protezione dei dati dei clienti

Rischio critico per identità, dati nel checkout e migrazione. Baseline 915f8d0a. Accettazione indipendente prima del codice.

## Requisiti e casi di rifiuto
Menu e demo pubblici. Cliente maggiorenne dichiarato prima di iniziare accesso Google o email. Nessuna registrazione da callback priva di prova, né ordini individuali o di gruppo da sessioni cliente senza prova. Login del personale distinto. Nessuna dichiarazione personale attribuita retroattivamente.
Data facoltativa GG/MM, incluso 29/02, rifiuto 31/04 e anno. Scelte separate per piattaforma e sede. Nessuna autorizzazione presunta da dati esistenti o marketing. Verificare assenza in altra sede, revoca prima della correzione e della campagna.
Conservare testo indirizzo per il ciclo contatti, rimuovere coordinate di consegna entro 14 giorni dalla prima acquisizione, incluse copie gruppo e dati pregressi. Proteggere consegne in corso. Riutilizzo solo dopo nuova ricerca. Provare scadenza, replay, riscrittura e rollback.
Per inattività solo destinatari ammessi in test, protezione superadmin, nessun invio manuale. Un esito dubbio o una dichiarazione di attività sopravvenuta non autorizzano cancellazione. Provare revoca, cancellazione e soglie 23/24 mesi e 30 giorni.

## Contratti e scritture
Il servizio checkout-api possiede identità, profilo e manutenzione. Login cliente con adult=1 e prova collegata all’avvio. Persistenza sulla sola identità autenticata. Senza conferma nuova autenticazione.
CustomerProfileMutation usa birthDate, birthdayForPizzaOS e birthdayStores con expected/value. Omissione conserva, null sulla data richiede la revoca esplicita di tutti i permessi attivi, revoca finale elimina la data. Il cliente modifica solo sé stesso. Confronto sotto lock, aggiornamento atomico insieme ad audit e agli altri campi. Conflitto su modifica concorrente incompatibile, mantenere la bozza. A risposta incerta rilettura prima del retry. Scartare letture tardive e non trasferire scelte tra sedi. Sede autorizzata solo alla correzione di data già condivisa.
Pulizia tecnica sotto lock del writer canonico, nessuna modifica a quote, importi e credenziali. Il retry non prolunga il termine. Dopo esito incerto rileggere i dati e i contatori. Avvisi con claim singolo per identità, controllo alla conferma.

## Disegno interno
Migrazione PostgreSQL idempotente, niente anno anche nell’audit, conferme di accesso indipendenti dal compleanno. Separazione tra autorizzazione al compleanno e canali promozionali anche al consumo. Controlli locali con fixture isolate e simulazione del trasporto. La verifica del rilascio rimane separata dai test locali.
## Verifica
La revisione indipendente e quella specialistica hanno guidato i test su accesso, concorrenza, revoca e scadenza. Controllati anche 29/02, date inesistenti, letture tardive dopo il salvataggio, variazione della data prima dell’assegnazione e rifiuto del primo canale riconciliato dopo la finestra. La riconciliazione resta consentita ma non apre un secondo invio fuori termine. Nessun invio reale di prova.
