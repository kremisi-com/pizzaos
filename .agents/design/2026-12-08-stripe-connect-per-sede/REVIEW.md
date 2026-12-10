# Collaudo Stripe Connect per sede

Collaudo del ramo `codex/mance-dopo-consegna` l’8 dicembre 2026. Due conti italiani già collegati sono stati verificati e adottati in due sedi di prova distinte. L’API PizzaOS e PostgreSQL 18 hanno girato in locale su uno schema isolato. Stripe CLI era autorizzata alla sola sandbox e inoltrava i webhook Connect firmati all’API. Il 3D Secure è stato completato nel browser nella pagina di prova di Stripe.

## Addebiti confermati in Stripe sandbox

| Sede | Prova | EUR | Addebito Stripe |
| --- | --- | ---: | --- |
| A · `acct_1Uk6pUAuNsudvXmN` | Ordine individuale con 3D Secure | 22,00 | `ch_3UkBsEAuNsudvXmN0a1jZuyV` |
| A | Aggiunta prima dell’accettazione | 8,00 | `ch_3UkBt9AuNsudvXmN0bCroXvM` |
| A | Mancia divisa, 1,51 al rider e 1,50 alla sede | 3,01 | `ch_3UkBtXAuNsudvXmN1xlc3Pn2` |
| B · `acct_1Uk6pZAoqmTrWlw7` | Quota di gruppo | 8,00 | `ch_3UkBtqAoqmTrWlw71bdVxWTO` |
| B | Saldo di gruppo | 22,00 | `ch_3UkBu3AoqmTrWlw71MpXk0CC` |
| B | Mancia dell’organizzatore alla sede | 2,00 | `ch_3UkBuOAoqmTrWlw71AqdM6VN` |
| B | Mancia al rider dopo ordine in contanti | 1,00 | `ch_3UkBuZAoqmTrWlw70PkAAYXQ` |
| B | Ordine individuale rimborsato dopo la sospensione della sede | 20,00 | `ch_3UkBufAoqmTrWlw700gfqrn1` |

La sede A ha ricevuto tre addebiti per 33,01 €. La sede B ne ha ricevuti cinque per 53,00 €. Ogni PaymentIntent era leggibile solo dal conto atteso. Il saldo disponibile e quello in attesa di PizzaOS coincidevano prima e dopo la prova. Gli elenchi Stripe dei movimenti e delle commissioni applicative della piattaforma contenevano zero addebiti e zero commissioni della prova. Le commissioni Stripe simulate risultavano sui saldi degli esercenti.

Gli eventi di pagamento hanno aggiornato gli ordini e il registro delle mance. Il rimborso richiesto da PizzaOS dopo la sospensione di B è riuscito sul conto B. Stripe ha confermato il rimborso integrale di tutti gli otto addebiti e lo schema locale di collaudo è stato rimosso.

## Copertura locale

Suite complete superate: 1.929 test del servizio su Node 24 e PostgreSQL 18, 757 test client e 530 test Admin. Superati anche lint, typecheck, build locali, contratto dello schema e controlli di architettura.

- PostgreSQL reale per permessi, revisione e adozione dei conti, creazione con risposta persa e recupero, restrizioni, riserva concorrente, rimborsi storici e webhook firmati con deduplicazione.
- Playwright con provider simulato per checkout individuale e pagamento/rimborso di una quota di gruppo. Il test client di recupero verifica che il cambio del conto rimonti Stripe Elements e impedisca conferme sul conto precedente.
- Generazione di un link ospitato verificata in sandbox con uno dei conti esistenti. La creazione iniziale, il rinnovo e il recupero del collegamento sono verificati localmente con Stripe simulato. Il pagamento a totale zero ha copertura di regressione locale.

Le prove documentano un backend locale collegato alla sandbox e i controlli locali delle app. La pubblicazione e le impostazioni commerciali richiedono un rilascio dedicato.
