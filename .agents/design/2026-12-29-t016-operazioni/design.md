# T016 · Operazioni della pizzeria

## Requisiti e accettazione indipendente

Critico per importi di vendita e isolamento. Decisioni 12, 14 e 15–18. Operatore della sede autorizzata, in Ordini (F11, F13, F17) e Piani acquistati (F25). La sede emette con il proprio sistema. Nessuna emissione, nuova modalità di pagamento, trasmissione fiscale, importazione personale, apertura di concessioni o diffusione della rubrica cliente.

- Due righe dello stesso prodotto con prezzi o sconti diversi rimangono distinguibili dopo modifiche del menu. Su 16 € con coupon 1,60 € e flessibile 0,43 €, il netto è 13,97 €, con consegna 3 € il totale è 16,97 €. Offerta già inclusa nel prezzo, piano, coupon, premio e flessibilità sono distinguibili, senza sottrarli di nuovo.
- Base di 8 € e aggiunta applicata di 9 € danno 17 €. Tentativo tardivo non applicato e rimborsi hanno esiti autonomi. Nessun incasso da sollecitare per annullamenti, nessuna carta addebitata per saldo nullo. Simulazioni distinte.
- Gruppo da 25 € con anticipo 10 € e contanti 15 €. Mostrare importi di competenza, anche al rientro dopo interruzione. Dopo chiusura e rimborso di 10 € il lordo rimane 25 €, la restituzione confermata è 10 €. Attesa e fallimento non sono restituzioni.
- Card e abbonamento espongono riferimento, durata, prezzo del periodo acquistato e stato anche dopo cambio listino. Una card non è una disdetta. Il prezzo non certifica l'incasso. In caso di dubbio confrontare il periodo con Stripe prima di agire.

- Il consenso cliente di ChatGPT permette la sola bozza personale. Revocare il token invalida la concessione e la verifica deve rifiutarlo. Conferma e pagamento solo sul sito della sede. Nessun permesso di Muse ereditato. Un addetto può operare solo per la sede autorizzata. Nessuna importazione personale da XMenu.

## Contratto

Sola lettura delle proiezioni esistenti IndividualOrder, GroupOperationalOrder e CustomerPlansAdminApi.memberships nel perimetro di sede. Checkout API resta autorevole. Nessuna nuova scrittura, archivio, credenziale, richiesta MCP o modifica al ciclo di vita. Nessuna deduzione di aliquote, orario d'incasso o identità del committente. A ogni nuova lettura sostituire i valori visualizzati con la proiezione corrente. In assenza del dettaglio economico coerente non ricostruire riparti.

## Disegno interno

Usare righe per posizione e importi in centesimi. Mostrare nel dettaglio esistente i valori del preventivo accettato, al netto delle agevolazioni. Tenere separati valori commerciali e singoli movimenti. Usare settlement per il gruppo e sottrarre solo aggiunte applicate per isolare la base individuale della carta. Per i contanti usare il totale corrente anche se una modifica operatore ha sostituito la comanda dopo un’aggiunta. Un saldo iniziale nullo può precedere una nuova aggiunta da incassare. In caso di gruppo chiuso interpretare le quote ancora in elaborazione alla luce dello stato dell’ordine. Nessuna seconda copia di stato. Condizioni di membership.plan anziché offerta corrente. Verifiche DOM, browser locale, test dei servizi esistenti e due revisioni indipendenti. Collaudi completi e integrazione cumulativa al coordinatore.
