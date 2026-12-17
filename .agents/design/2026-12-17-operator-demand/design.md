# Comande da operatore e domanda della sede

Rischio critico per ordini, pagamenti, isolamento e concorrenza. Base f3c9030e.
La bacheca, il calendario, i reparti, le partenze e il warehouse esistono. Nessuna statistica aggiunta alle comande.

## Requisiti e prove indipendenti della prima fase

L'operatore della sede inserisce telefono, banco o altro canale anche senza account, telefono ed email. Dalla bacheca solo oggi locale, da Ordini anche il futuro nel calendario online. Preventivare non riserva. Due richieste sull'ultimo posto producono un solo ordine salvo deroga esplicita nella fase successiva. Dopo conferma appare una sola comanda accettata, senza avvio implicito né scadenza. Nessun effetto su identità, fedeltà o notifiche dello staff. Verificare anche la revoca fra preventivo e invio, il cambio di prezzo e una risposta persa dopo commit.

Decisione di Andrea del 17 dicembre. Elettronico esterno alla creazione soltanto se incassato. Altrimenti scelta fra contanti ed elettronico al completamento. Nessun addebito Stripe o cassa fiscale.

## Contratti

Checkout API autorizza ogni accesso alla sede. POST /v1/pilot/operator/quote riceve carrello e superficie. POST /v1/pilot/operator/orders aggiunge canale, impronta, chiave idempotente, nome e telefono facoltativi e indicazione di incasso esterno. GET /v1/pilot/operator/orders/:idempotencyKey con storeId recupera solo l'esito di quell'operatore e sede. Dati opzionali omessi assenti, null non valido. Chiave riusata con dati diversi in conflitto. Conferma e riserve di ingredienti e fascia nella medesima transazione, con riverifica di permessi, orologio, menu e disponibilità. Il completamento registra il mezzo effettivo una sola volta.

## Disegno interno

Usare preventivo canonico e selezioni del repository per preflight e riserva, riferimento ospite univoco senza account. Nessuna associazione al carrello, coupon o saldo del dipendente. Su risposta incerta rileggere prima di riprovare con la stessa chiave, conservando la bozza. Ignorare risposte tardive o di altra sede, invalidazioni durante scritture richiedono riconciliazione. Non includere dati personali nelle misurazioni. Operazioni da pannello con conferma umana.

## Chiarimenti del 17 dicembre

Solo rider della sede. La rubrica senza account scade dopo dodici mesi dall'ultimo ordine, senza modificare lo storico contabile. Verificare informativa prima del rilascio. Prodotti e quantità modificabili fino al termine della preparazione, con conferma dopo avvio. Per i gruppi già finanziati solo orario e note. Differenze Stripe tramite flussi esistenti, contanti ed elettronico esterno con registrazione esplicita dell'incasso o restituzione. XMenu già acquisito localmente, prove sintetiche senza caricare dati reali. Testi funzionali italiani autorizzati, landing e piani invariati.

## Fasi 2–4

Solo perimetro di sede autorizzato. Avviso e impronta della capacità per cucina e rider, nuova conferma se cambiano le condizioni. Stock e orari di chiusura non derogabili. La rubrica usa gli ordini inviati, limitata a numero completo, nessuna duplicazione dei dati o targhetta marketing.
Modifica con stesso preventivo e comando, edit.orderId ed expectedRevision, chiave idempotente distinta per intenzione. In transazione bloccare ordine, riserve vecchie e nuove e verificare stato e pagamento. Preventivo al netto del proprio carico, mai al netto di quello altrui. Prodotti e quantità fino alla fine della preparazione. Dopo avvio avvisare sui reparti e confermare, conservare lo storico, non ripetere una lavorazione pronta invariata. Nessun movimento Stripe implicito. Vietato trasformare il canale o il mezzo di pagamento attraverso una modifica. Due modifiche della stessa revisione in conflitto, esito incerto riconciliato per chiave.
