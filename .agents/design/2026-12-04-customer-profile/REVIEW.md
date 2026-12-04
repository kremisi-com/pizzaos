# Riesame del profilo cliente completo

## Esito e perimetro

Implementazione locale del piano approvato nella chat del 4 dicembre 2026: sette sezioni mobile, dati personali/fiscali con autosalvataggio condizionale, nascita confermata/correzione assistita, coupon personali/pubblici, preferenze e campagne manuali/compleanno email/push, card/abbonamenti della sede e gestione admin. WhatsApp rinviato, nessuna emissione fiscale, nuova analytics o campagna per inattività/dopo ordine. Billing PizzaOS della demo distinto dai piani della sede.

Requisiti e contratti precedono implementazione e test. Un agente indipendente, senza accesso al disegno interno o all'implementazione, ha scritto test di accettazione profilo/engagement/piani e client, registrando RED; le suite sono poi diventate GREEN. Le estensioni successive dei test verificano recuperi, guardie e integrazione reale PostgreSQL.

## Verifiche locali

- Suite completa repository con Node **24.22.3**, PostgreSQL **18** locale dedicato, due worker: **3.153 passaggi e 3 timeout**, zero skip/TODO. I tre file coinvolti (`entity-ordering-effects`, `entity-transactions`, `inventory-writes`) sono stati rieseguiti isolatamente senza aumentare i timeout: **126/126 passati**. La precedente esecuzione su Node25 aveva evidenziato anche il requisito Node24 del benchmark: non è stata usata per dichiarare un gate verde.
- Accettazione indipendente backend: profilo9, engagement9, piani10. Economia/Stripe/job dei piani:30 casi complessivi mirati, più PostgreSQL3/3 dopo l'ultima estensione gruppo. Le 44 regressioni PostgreSQL di ordinazione/effetti/lifecycle sono passate anche nella verifica del modulo.
- PostgreSQL profilo/engagement:8/8 finali, su pool distinti e schemi isolati. Verificati nome Auth.js/contatto condiviso, CAS stesso campo e campi indipendenti, audit, coupon privati/publici e relativa persistenza, outbox incerta dopo restart, revoche concorrenti dei ruoli e dei consensi.
- Profilo client:14/14 dopo le ultime guardie di uscita/cambio sede. Completamento telefono:7/7, compresi risposta persa e modifica remota. Suite mirata profilo/checkout/telefono già passata; suite admin completa76 file/463 casi al momento dell'esecuzione, quindi nuova suite marketing ampliata12/12.
- Browser `checkout-profile`:3/3 (telefono/checkout, nascita/fisco/preferenze/coupon, piano con risposta persa/sconto/disdetta/rimborso). Browser `customer-marketing`:1/1 (directory, correzione, coupon, campagne, compleanno e pubblicazione piano). Regressioni browser `order-push`:4/4 e `promotions-loyalty`:2/2 (individuale e gruppo con ripristino benefici). Controllate schermate a320/390/1280px e immagine admin; nessun overflow o errore JavaScript nei nuovi scenari.
- Typecheck e lint di client, admin e servizio riusciti; typecheck dominio e fixture riusciti. Architettura4/4 e controllo diff puliti. Build di produzione client/admin/servizio riuscite; servizio compila27 step/4 workflow. Directory Next isolate e riferimenti generati esclusi dal commit.

La prova PostgreSQL gruppo usa due servizi/pool: anticipo ospite800 centesimi invariato; residuo host2000, piano10% ->1800, totale2600 e settlement800/1800. Riavvio legge un utilizzo consumato; il successivo preventivo non concede un secondo utilizzo.

## Casi verificati e limiti

Expected/value preservati su conflitti e richieste accodate; riconciliazione dopo esito incerto prima del retry; nessun nuovo invio dopo smontaggio. Piani acquistati immutabili ai rinnovi; quote prive di riserva, checkout atomico con ultimo utilizzo conteso, annullamento ripristina una volta, rimborso monetario su ordine conservato non ripristina. Fallimento definitivo rimborso richiede nuova azione confermata e nuova chiave; incerto/pending conserva il recupero.

Ruolo/consenso sono verificati nella transazione di ammissione del claim. Revoca precedente impedisce l'invio; successiva non ritira un effetto già ammesso. Provider fuori dai lock, finalizzazione non subordinata al vecchio ruolo. Il ciclo compleanno è durevole alla mezzanotte locale e usa identità annuali per deduplica.

Stripe e invii email/push nei browser sono provider della fixture, non prove di addebito o consegna esterna. PostgreSQL è reale ma locale. Nessuna migrazione remota, configurazione dei segreti, invio marketing live o deploy manuale è stato effettuato. Prima dell'attivazione servono migrazione esplicita, configurazione separata marketing e collaudo di acquisti/rinnovi/rimborsi reali in sandbox, Workflow cloud e ricezione fisica push. Esiti SMTP non riconciliabili restano incerti, senza duplicazioni alla cieca. D16/D31 restano decisioni d'esercizio distinte. Il gate globale `verify:web` con tutte le configurazioni browser non è stato eseguito integralmente: sono state eseguite la suite repository e le configurazioni pertinenti indicate.
