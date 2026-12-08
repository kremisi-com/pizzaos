# Stripe Connect per sede

Piano approvato e implementato sul ramo dedicato. Base di lavoro `6675fe54`, che include le mance dopo la consegna. [Risultati locali e in sandbox](REVIEW.md). L’incasso commerciale richiede un rilascio dedicato.

## Obiettivo

Una sede collega una volta un conto Stripe dell’esercente, utilizzabile per ordini individuali, ordini di gruppo, aggiunte e mance dopo la consegna. Il locale usa il proprio Stripe Dashboard e riceve gli incassi nel proprio saldo Stripe, con accrediti sul suo conto bancario. Ogni nuovo pagamento per questi flussi è un addebito diretto del conto connesso, in EUR, con le commissioni Stripe a carico dell’esercente. L’integrazione iniziale applica una commissione PizzaOS pari a zero.

La piattaforma usa le proprie credenziali Connect per operare nel contesto autorizzato dell’esercente. Il conto viene determinato dal backend a partire dalla sede canonica. La disponibilità del pagamento con carta richiede un conto idoneo. I contanti seguono le regole della sede e gli ordini con totale zero conservano il percorso senza addebito.

## Architettura e responsabilità

- `checkout-api` possiede il collegamento per sede e ambiente, lo stato Stripe, la scelta autorevole del conto, i tentativi e il recupero dei pagamenti.
- `admin` colloca il collegamento nella configurazione esistente della sede. Il team PizzaOS avvia l’associazione e il titolare autorizzato completa la verifica sul sito di Stripe. Il registro delle mance conserva la liquidazione della quota al rider effettuata dalla sede.
- `client` riusa Stripe Elements. Riceve il contesto Stripe autorizzato prima di montare i campi carta e lo confronta con quello del tentativo. Ordine e mancia restano addebiti distinti.
- `@pizzaos/domain` espone i contratti condivisi dal servizio e dalle app.

## Scelte di progetto

- Riutilizzare Accounts v1 con le proprietà del conto equivalenti a Standard, già collaudate. Il titolare usa la Dashboard completa e Stripe raccoglie i requisiti. Per un conto già collegato, verificare titolarità e accesso prima di riutilizzarlo. Per un conto Stripe indipendente già esistente, verificare in sandbox il percorso di collegamento supportato prima di offrirlo dal pannello.
- Salvare il collegamento nel database al posto della mappa statica delle mance. Importare associazioni verificate nell’ambiente giusto con anteprima e controllo dei conflitti. Rendere operativa una sola fonte dopo la migrazione.
- Usare un unico endpoint Connect per ambiente per lo stato dei conti e la riconciliazione di ordini e mance. L’endpoint degli eventi piattaforma continua a riconciliare i pagamenti storici di piattaforma e i flussi che già gli competono.
- Salvare su ogni tentativo il conto titolare prima di contattare Stripe. Tentativi, rimborsi e webhook usano quella titolarità. Un conto assente, sospeso o ambiguo blocca i nuovi addebiti con carta della sede.
- Prima del passaggio, individuare gli ordini e gruppi aperti con pagamenti precedenti ancora da regolare. Completare il recupero o chiuderli secondo i percorsi esistenti prima di abilitare Connect per la sede. Gli ordini storici completati mantengono il proprio conto di incasso per i rimborsi e possono ricevere una nuova mancia sul conto attivo della sede.

## Sequenza

1. Collegamento per sede, autorizzazioni, stato e migrazione delle associazioni esistenti.
2. Addebiti diretti e aggiornamento di tutti i checkout cliente con carta.
3. Riconciliazione, notifiche Stripe, rimborsi, gestione dei pagamenti storici e controlli di passaggio.
4. Collaudo completo con due sedi e due conti sandbox. Registrare SHA, ambiente, prove e limiti. Un rilascio live richiede una decisione dopo il collaudo e la verifica dell’ambiente commerciale separato.

[Addebiti diretti](https://docs.stripe.com/connect/direct-charges?platform=web&ui=elements) · [Configurazione dei conti](https://docs.stripe.com/connect/migrate-to-controller-properties) · [Onboarding](https://docs.stripe.com/connect/standard-accounts) · [Webhook Connect](https://docs.stripe.com/connect/webhooks?accounts-namespace=v1)
