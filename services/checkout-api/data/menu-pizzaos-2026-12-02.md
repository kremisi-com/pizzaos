# Allineamento del menu La Pizza Speciale al menu commerciale fornito

Il 2 dicembre 2026 Andrea ha approvato il menu commerciale fornito come riferimento completo e l'aggiornamento del menu già pubblicato, mantenendolo pubblicato nell'ambiente di sviluppo. La [fotografia dei contenuti](menu-pizzaos-2026-12-02.json) registra la fonte e l'assortimento risultante; non è un manifest da passare ai precedenti comandi di importazione.

Gli identificativi tecnici e i nomi file riportati sono normalizzati al prefisso PizzaOS il 3 dicembre 2026; questa normalizzazione non rinnova le verifiche storiche.

## Contenuti pubblicati

- 43 prodotti in cinque categorie: 15 pizze, due stuzzicherie, 13 birre, due box, cinque bevande e sei dolci.
- Impasto del mese Fichi e noci (+2,50 euro), Biancaneve (13,90 euro) e Noel (10,80 euro). Conservati gli altri gusti e prezzi presenti nella fonte.
- Birre effettive del birrificio Serra Storta: 12 referenze da 33 cl a 5 euro, Bianca da 50 cl a 6 euro. Box da tre/sei bottiglie a 15/30 euro, ripetizioni ammesse, Bianca esclusa. Portachiavi apribottiglie e mini boccale da 4 cl sono descritti come omaggi commerciali; non sono aggiunti consumi di magazzino per questi oggetti.
- Coca-Cola, Zero e Zero Dark senza caffeina in vetro da 33 cl; acque San Benedetto Millennium da 50 cl. Aggiunti Bella Elena e Crostatina al pistacchio e cioccolato. Rimossi dal nuovo pubblicato i prodotti non presenti su menu commerciale fornito, il panino, il menu combinato e il messaggio di test.
- Aggiornati 34 prezzi extra del Magazzino e la variante mozzarella senza lattosio (+1,30 euro). Rimozioni ingredienti e aggiunte usano il comportamento nativo PizzaOS. Il listino extra è condiviso dalla sede: le altre bozze conservano i propri dati, ma alla successiva pubblicazione recepiscono la configurazione corrente del Magazzino.
- Arcobaleno e Tre Formaggi usano i riferimenti già esistenti a mix di verdure/tris di formaggi secondo disponibilità. Nessuna nuova composizione dedotta per generare immagini.

## Applicazione e verifiche

Target autorevole: Neon `calm-glitter-31577798`, branch `br-rough-butterfly-bgla1pdz`, database `pizzaos_test`, sede `verifica-online`. Il menu pubblicato mantiene il titolo **La Pizza Speciale**, con ID tecnico `pizzaos-20261202-speciale` e revisione workspace 175.

Il pannello vieta la modifica diretta del pubblicato. L'operazione ha usato le stesse operazioni canoniche `saveDraft` e `publish` del servizio, all'interno di un'unica transazione PostgreSQL con aggiornamento delle proiezioni Realtime. Il pubblicato precedente è conservato come bozza. Sono state confrontate le tre bozze preesistenti e tutte le parti dello snapshot esterne al menu/Magazzino della sede: nessuna modifica a sedi diverse, ordini, pagamenti, riserve o configurazioni esterne.

Analisi preventiva, validazione canonica e rilettura dopo commit superate. Controllati 43 prodotti senza duplicati, cinque categorie, quattro impasti, 34 extra, prezzi delle 15 pizze e cardinalità/alternative/prezzi delle due box.

Controlli del servizio sul checkout corrente: `pnpm typecheck` e `pnpm build` superati. `pnpm test`: 1.066 test passati e 59 saltati; quattro suite PostgreSQL non inizializzate perché manca `PIZZAOS_TEST_DATABASE_URL` verso il database dedicato `pizzaos_individual_test` (`postgres-read.contract`, `benchmarks/read-getters`, `realtime/http.contract`, `realtime/repository.contract`). Nessuna modifica applicativa è stata introdotta per questo aggiornamento di dati. La build locale non è stata distribuita.

Verifica browser sull'admin e sul client pubblico: menu aggiornato presente; box da tre con tre unità della stessa birra a 15 euro; Biancaneve con Fichi e noci a 16,40 euro; listino extra aggiornato. Nessun ordine inviato e nessun pagamento eseguito. Nessun deploy applicativo richiesto: è un aggiornamento di contenuti persistiti.

## Dati conservati e limiti

Le giacenze preesistenti non sono sostituite dalle quantità temporanee mostrate da menu commerciale fornito. Le nuove voci hanno scorta non tracciata; le dosi sconosciute restano null. Restano quindi esauriti, secondo il Magazzino PizzaOS, impasto integrale, bocconcini di pane, barchetta e bocconcini alla Nutella. Con la policy corrente il client nasconde gli esauriti: il pubblicato contiene 43 prodotti, mentre la lettura cliente verificata ne presenta 40.

Le schede allergeni del Magazzino preesistente, inclusi dati inseriti durante le prove, non sono state corrette né certificate confrontando il solo catalogo commerciale. Le nuove referenze prive di scheda restano da verificare. Questa evidenza attesta l'allineamento commerciale e la pubblicazione, non una verifica delle schede alimentari.

Non sono state importate o generate foto in questo aggiornamento. Il pulsante di generazione immagini dalla descrizione rimane un intervento futuro richiesto da Andrea, non implementato.
