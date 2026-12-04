# Allergeni dimostrativi del Magazzino — La Pizza Speciale

Il 4 dicembre 2026 Andrea ha autorizzato associazioni dimostrative per tutte le voci riconoscibili, correzione delle associazioni di prova comprese. Non sono dati ricavati da etichette o schede tecniche e non attestano una verifica alimentare reale.

Destinazione: sede `verifica-online`, database `pizzaos_test`, progetto Neon `calm-glitter-31577798`, branch `br-rough-butterfly-bgla1pdz`. Inventario letto tramite API operatore: 122 voci. Applicato un unico batch di 56 aggiornamenti `food` tramite `PUT /v1/pilot/stores/verifica-online/inventory`, con coppie `expected`/`value` e nessuna creazione. Risposta HTTP 200, request ID `77625d90-7b0c-47bb-9372-cfb190fb0b79`. Le altre 66 schede sono rimaste invariate.

## Associazioni applicate

Le stesse associazioni sono state applicate ai duplicati, conservando identità e nomi originali.

| Voci | Contiene |
| --- | --- |
| Mozzarelle, inclusa senza lattosio; brie, gorgonzola, parmigiano, ricotta, scamorza, tris di formaggi | Latte |
| Acciughe e tonno | Pesce |
| Pane, bocconcini semplici, farina integrale, mix di farine; impasti tradizionale, integrale, mais e castagne; birre ordinarie | Glutine |
| Impasto fichi e noci | Glutine, Frutta a guscio |
| Pesto di Pra’ senza aglio | Latte, Frutta a guscio |
| Nutella | Soia, Latte, Frutta a guscio |
| Bocconcini alla Nutella | Glutine, Soia, Latte, Frutta a guscio |
| Barchetta pronta | Glutine, Latte |
| Cheesecake ai frutti rossi | Glutine, Uova, Latte |
| Cheesecake al pistacchio | Glutine, Uova, Latte, Frutta a guscio |
| Bella Elena, Sacher, crostatina al pistacchio e cioccolato | Glutine, Uova, Soia, Latte, Frutta a guscio |

Per le altre voci riconoscibili sono conservati gli elenchi vuoti; sulle due voci Pomodoro sono state rimosse le associazioni di prova incoerenti. Nessuna possibile traccia è stata aggiunta. Le composizioni degli impasti misti e dei dolci sono assunzioni dimostrative approvate, non composizioni accertate dei prodotti commerciali.

## Eccezioni concordate

- **ERICA gluten free**: scheda vuota conservata; composizione non determinata.
- **Impasto di prova**: conservati Contiene Glutine e Può contenere Crostacei, Uova; dati di prova preesistenti, non verificati.

## Verifica online

Verifica conclusa alle 12:59 UTC (13:59 italiane): tutte le 122 schede persistite nelle entità PostgreSQL corrispondono alla rilettura API operatore. Il confronto con la sede precedente, applicando soltanto i 56 cambiamenti previsti ed escludendo la revisione di configurazione, conferma che gli altri dati sono identici: nomi, scorte, prezzi, dosi, ordine, prodotti e menu conservati.

Il catalogo pubblico su `lapizzaspeciale.pizzaos.app` risponde HTTP 200: i 661 riferimenti `foodIngredients` dei 51 prodotti corrispondono alle schede correnti del Magazzino, senza nuova pubblicazione. Questa è una verifica API/DB della proiezione alimentare, non una nuova prova del rendering nel browser. La sessione tecnica temporanea dell'operatore esistente è stata rimossa dopo la verifica. Nessun ordine, pagamento, email o deploy eseguito.

Nessuna modifica a codice, contratti pubblici o schema. Non sono state rieseguite suite applicative per questa configurazione di contenuti; il controllo consiste nel confronto completo dei dati salvati e della proiezione pubblica.
