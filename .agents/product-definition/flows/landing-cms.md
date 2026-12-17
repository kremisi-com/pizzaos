# Landing e CMS

F21 collega la [landing](../../../apps/landing/src/features/showcase/README.md), il [super admin](../../../apps/admin/src/features/site-cms/README.md), il [servizio](../../../services/checkout-api/src/site-cms/README.md) e la [registrazione per sede](restaurant-onboarding.md). Le [100 decisioni](../../design/2026-12-17-landing-cms/design.md) descrivono il lancio commerciale.

## Percorso

- Il visitatore legge l’ultima pubblicazione. Nel catalogo può cercare per disponibilità e piano. Le simulazioni usano dati locali, senza ordini reali. Le animazioni visibili ripartono dopo tre secondi dall’ultimo fotogramma o dall’ultimo clic, senza barra di riproduzione. Il focus da tastiera sospende il ciclo. Con movimento ridotto si mostra la scena finale. La demo apre le due esperienze [POC isolate](poc-and-interface.md).
- La hero corrente occupa con la testata almeno una schermata e cresce se il contenuto richiede spazio. Senza immagine CMS mostra la dashboard, il telefono e la scheda di consegna originali al posto della simulazione. Titolo, testo e pulsanti restano quelli della variante pubblicata.
- Una nuova sede può iniziare con Essential o Grow. Complete espone prezzo e lista d’attesa. Il simulatore stima un risparmio al variare dei costi della sede. La stima non rappresenta una garanzia.
- Il super admin prepara le modifiche, verifica l’anteprima e pubblica con entrambe le revisioni attese. Lo storico ripristina in bozza anche prezzi e varianti. Le condizioni già assegnate alla sede restano fissate. Il selettore della grafica precedente della sezione prevale sulla variante per Hero, prima/dopo, operazioni, statistiche e catalogo.
- Le richieste di contatto, dimostrazione, catene e lista d’attesa includono la provenienza e le varianti quando disponibili. Il ricontatto è manuale e l’esportazione CSV è riservata al super admin. Un clic esterno senza modulo non identifica un contatto.
- Il test iniziale distribuisce le varianti A e D della Hero con peso uguale. I conteggi per esperimento sono cumulativi. Visite e clic non sono visitatori unici. Dati di provenienza dichiarati dal browser, blocco degli script, ricaricamenti e più visite della stessa persona limitano l’interpretazione statistica. Usare un nuovo test per un’altra ipotesi e non sommare ricavi di esperimenti diversi. Il vincitore è scelto dall’operatore. Nessun aggiornamento automatico dei prezzi.

## Confini del lancio

Il catalogo presenta le disponibilità concordate per il lancio. La creazione degli ordini al telefono e al banco è un prerequisito operativo separato, definito nel piano della domanda. La Visualizzazione Operativa esistente gestisce già le comande. Restano separati l’inserimento da Ordini anche per date future, l’inserimento per oggi dalla Visualizzazione Operativa e la conferma automatica. Previsioni della domanda e assegnazione automatica dei rider non sono promesse in questa pubblicazione.

Le quote di verifiche 50, 200 e 500 e i crediti foto sono configurazione commerciale. I contatori e l’acquisto dei pacchetti, la restrizione di ciascuna funzione per piano, il cambio piano Stripe e il recupero a 90 giorni richiedono completamento nei servizi proprietari. I controlli online, le prove con provider e il consenso per la misurazione sono verifiche distinte dal collaudo locale.
