# Recesso online da card e abbonamenti

Estensione approvata T016 di [Card e abbonamenti della sede](customer-profile.md#card-e-abbonamenti-della-sede). [Fonte normativa e disegno](../../design/2026-12-29-t016-recesso/design.md).

## Cliente

Nel profilo autenticato, sezione Abbonamento, sono identificati sede, tipo, nome, periodo se disponibile e riferimento del contratto. Anche dopo scadenza, utilizzo o disdetta è possibile trasmettere la dichiarazione. Il catalogo nascosto non impedisce l'accesso dal profilo centrale ai propri contratti. Sul sottodominio valgono i limiti di visibilità del sito, il profilo non è raggiungibile se oscurato.

1. «Recedere dal contratto qui» apre il riepilogo. Verificare nome modificabile, contratto e consegna elettronica nel profilo con file di testo. Indietro non trasmette.
2. «Conferma recesso» trasmette la dichiarazione. La risposta consegna la ricevuta e avvia il download. La copia contiene testo, identificativi, data e ora UTC di trasmissione ed è salvabile fuori dall'account. Il cliente può scaricarla di nuovo se il browser blocca il download o perde la risposta.
3. Una risposta incerta richiede rilettura. Se manca la ricevuta si può confermare di nuovo. Se esiste già con nome differente, resta consultabile la prima dichiarazione. Nessuna sovrascrittura. Cambio di sessione rilevato o accesso negato rimuovono i dati personali. Una lettura transitoria fallita conserva la bozza.

## Sede e servizio

In Marketing, Piani acquistati, l'operatore autorizzato può consultare e aggiornare le dichiarazioni con riferimento cliente e testo originale. Valuta gli effetti economici separatamente. La dichiarazione non modifica rinnovo, account, utilizzi, rimborsi o ordini. Non si presume alcun esito o termine.

Checkout API registra l'evidenza nella stessa entità cliente/sede e la conserva al riacquisto. I tentativi iniziali pendenti o certamente abbandonati non costituiscono acquisti. Una verifica successiva del pagamento non nasconde il contratto acquisito. I vecchi stati scaduti privi di evidenza certa di abbandono restano consultabili. Non si ricostruiscono entità già sostituite prima dell'introduzione dello storico.

## Verifica

Contratto, route e isolamento in `customer-memberships.acceptance.test.ts`, provider simulato in `customer-memberships/stripe.test.ts`, due pool in `customer-memberships/postgres.test.ts`. Interazioni in `customer-withdrawals.contract.test.tsx` e `customer-marketing.contract.test.tsx`, download in `tests/e2e/customer-membership-profile.spec.ts`. Nessun invio esterno e nessuna verifica online. La cancellazione dell'account e le relative regole di conservazione sono gestite separatamente.
