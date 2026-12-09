---
name: pizzaos-import-pizzeria
description: Prepara in PizzaOS una copia dimostrativa di una pizzeria esistente e del suo menu a partire da un sito, PDF, foto, listino o sede PizzaOS. Usa la skill per creare una sede di test o importare un menu in bozza da mostrare al ristoratore.
---

# Importare una pizzeria in PizzaOS

Parti dalla radice del repository PizzaOS e segui le sue istruzioni. Il risultato è una sede di test con il menu riconoscibile e verificato. Quando Andrea chiede un sito da condividere, il risultato include il link cliente verificato senza login. Con la fonte e una destinazione autorizzata, esegui il flusso fino alla verifica. Se Andrea chiede solo una trascrizione o un piano, consegna quello.

## Verifica le capacità MCP

- Se il server PizzaOS è collegato a Codex, chiama `capabilities` e poi `store_search`. Rileggi le capacità per la sede, se identificata. Registra versione, sede e ID disponibili. Preferisci MCP quando può coprire tutte le fasi richieste. Se manca un’operazione, usa il pannello nel punto in cui serve, conservando gli ID, le revisioni e le ricevute già ottenute. Segui le [istruzioni di collegamento](../../../services/checkout-api/mcp-pilot.md).
- Crea o configura una sede di test con ordini disattivati e palette verificata. Usa `store_address_search` per scegliere la corrispondenza confermata. L’email pubblica è un campo del profilo. Chiama `store_operator_grant` soltanto dopo la richiesta esplicita per la sede e l’email operatore.
- Usa `menu_import_preview` per confrontare categorie, ordine, prezzi, ingredienti, formati, impasti e supplementi con la fonte. Esegui `menu_import_apply` con lo stesso manifest, l’impronta dell’anteprima e le revisioni approvate. Rileggi con `menu_read`. Se la risposta si perde, usa `menu_import_status` con la chiave originale prima di riprovare. Riapri l’anteprima in caso di conflitto e conferma i cambiamenti.
- Carica gli originali autorizzati con `image_upload` e applicali alla bozza revisionata. Per ogni prodotto senza foto, riusa l’ultima richiesta di generazione della stessa bozza e conserva l’identificativo. Controlla stato e risultato con `image_generation_read` prima di inviare di nuovo. Una foto generata si visualizza per la verifica e si applica esplicitamente con `menu_photo_apply`.
- Prepara le promozioni con le capacità dedicate. Su richiesta esplicita, rileggi `menu_publication_preview`, pubblica il menu e poi i banner collegati. Usa `storefront_verify` e apri il sito da un browser senza sessione per confrontare nome, menu, immagini, banner e ordini disattivati. Se la verifica fallisce, conserva gli ID degli elementi riusciti e riprendi dal passaggio ancora pendente.

## Parti dai colori della fonte

Prima di preparare il menu, apri la fonte visiva e individua il primario usato per azioni e titoli e il secondario ricorrente. Preferisci i colori effettivi dei componenti visibili, annota i codici esadecimali e verifica l’anteprima. Se l’origine è un listino privo di identità visiva, cerca il sito ufficiale oppure chiedi ad Andrea quando la scelta resta ambigua. In PizzaOS imposta la palette in **Profilo → Identità e contatti** come prima configurazione dopo la creazione della sede e rileggila prima di passare al catalogo.

## Raccogli e confronta i dati

- Usa il materiale indicato da Andrea. Per una pizzeria esterna, cerca la sua fonte ufficiale se manca il link e il locale è identificabile con certezza. Per una sede PizzaOS, usa letture autorizzate di Profilo e Menu. Conferma quale sede o versione usare se più fonti si contraddicono su dati rilevanti e la versione corretta resta incerta.
- Raccogli nome della sede, indirizzo, contatti del locale e orari documentati. Trascrivi categorie, ordine, nomi, descrizioni, ingredienti dichiarati, prezzi, formati, impasti e supplementi. Distingui prezzo base, supplemento e prezzo per formato. Conserva un riferimento alla pagina o al file e, per prezzi discordanti, al relativo canale di vendita.
- Mantieni nomi, titoli ed etichette della fonte. Per nuove etichette visibili, suffissi o valori di ripiego, chiedi la scelta ad Andrea e attendi. Usa logo e foto della fonte quando il riuso è autorizzato. Lascia in sospeso prezzi illeggibili, allergeni non dichiarati e altri dati mancanti. Una lista allergeni vuota non prova assenza di allergeni. Se il pannello richiede un valore mancante, raccogli le sole decisioni bloccanti in una domanda.
- Da una sede PizzaOS copia solo il profilo commerciale e il menu concordati. Ricrea i riferimenti a Magazzino e ai media nella destinazione tramite i flussi supportati. Lascia fuori ordini, clienti, operatori, scorte effettive, promozioni, canoni, Stripe e credenziali.

## Prepara la sede e il menu dal pannello quando serve

1. Verifica l'origine di test e la destinazione autorizzata. Identifica la sede per ID e nome, oltre all'ambiente. Prima di creare cerca una sede già predisposta per la stessa importazione. Distingui l'email pubblica di contatto dall'email operatore e assegna accesso alla sede solo all'indirizzo autorizzato per quel ruolo. In caso di corrispondenza incerta o conflitto chiedi ad Andrea. La demo autenticata `/poc` usa dati locali e non legge le sedi persistenti del pilota.
2. Per una nuova sede usa **Pizzerie → Nuova sede** come superadmin. Conferma l'indirizzo tramite la ricerca del Profilo. Completa identità e media dal Profilo dopo la creazione, secondo le istruzioni del pannello. Tieni la sede di test fuori dal flusso di sottoscrizione e verifica che la preparazione non abbia attivato la ricezione di ordini. Se una risposta è incerta, rileggi la sede per ID prima di tentare nuovamente la creazione.
3. Per inserimenti semplici usa **Menu** per la bozza e **Magazzino** per gli ingredienti. Per un listino esteso, se il formato è compatibile e le scorte di prova sono già approvate, usa l'importazione isolata documentata in `services/checkout-api/data/menu-demo-2026-11-25.md`. Costruisci un nuovo manifest in un percorso locale, dai tipi correnti e dalla struttura dell'esempio. Usa ID tecnici stabili e un prefisso dedicato alle scorte demo. L'importatore richiede scorte intere da zero in su, almeno una voce di Magazzino e riferimenti di ricetta isolati. Quando questi requisiti non corrispondono ai dati, usa il pannello o chiedi ad Andrea per l'eventuale configurazione dimostrativa.
4. Per il manifest, dalla directory `services/checkout-api` usa `pnpm exec tsx src/import-isolated-demo-menu.ts <manifest.json>` in analisi. Servono `PIZZAOS_ENVIRONMENT=test` e la connessione autorizzata al database `pizzaos_test`, fornita nell'ambiente del processo. Controlla la sede, il riepilogo, i conteggi e le corrispondenze con la fonte. Aggiungi `--apply` al medesimo comando quando il caricamento è autorizzato e l'analisi è coerente. Se la bozza esiste già con modifiche o ci sono collisioni, rileggi e chiedi come risolverle. Se l'esito è incerto, rileggi prima di riprovare. Usa l'importatore isolato per la demo, perché `menu:import` può riconciliare il catalogo esistente.

## Completa le immagini e i banner

- Associa a ogni prodotto la sua foto originale autorizzata, quando presente. Per ogni prodotto senza foto riusa **Genera con AI** nel Menu se disponibile, oppure genera un’immagine e caricala con il flusso foto del prodotto. Basati sui dati dichiarati e controlla ingredienti, formato e corrispondenza prima di applicare. Per bevande generiche usa confezioni senza marchi aggiunti. Registra quali immagini sono originali e quali generate. Rileggi lo stato prima di un nuovo invio se un risultato generato è incerto.
- Per voci evidenziate con banner richiesti usa **Marketing → Promozioni**. Crea un banner per prodotto, usa titolo, foto e prezzo della fonte e abilita **Mostra nella home**. L’anteprima Admin funziona in bozza. Il collegamento selezionabile e la pubblicazione del banner richiedono il prodotto nel menu pubblicato. In una demo cliente autorizzata pubblica prima il menu, quindi collega e pubblica i banner sulla sede di test.

## Verifica e consegna

- Riapri la sede e la bozza in **Admin → Menu**. Confronta con la fonte identità, ordine delle categorie, conteggi, prezzi, supplementi e scelte. Apri **Anteprima** e controlla foto e prodotti rappresentativi, inclusa almeno una voce con varianti se presenti.
- Consegna il percorso o link autorizzato dell'anteprima admin, la fonte, i conteggi e i dati rimasti da confermare. Specifica quando serve accesso operatore. Per una presentazione senza accesso al pannello, puoi fornire schermate della bozza, senza mostrare dati operativi estranei alla demo.
- La pubblicazione è un'azione separata e richiede una richiesta esplicita per la sede corretta. Se autorizzata, segui la procedura del pannello e verifica il link cliente dal browser. Per un link da condividere, verifica anche il sottodominio della sede e il sito aperto senza sessione Admin, su mobile e desktop. Controlla palette, immagini, banner, prezzi e varianti. Mantieni gli ordini disattivati se l’obiettivo è mostrare il menu. Indica fino a quale punto hai verificato davvero il flusso.

## Riferimenti nel repository

- `apps/admin/README.md` per l'accesso superadmin. `.agents/product-definition/flows/store-configuration.md` per creazione, indirizzo e logo.
- `apps/admin/src/features/catalog/README.md` e `.agents/product-definition/flows/menu-ordering.md` per bozza, anteprima e pubblicazione.
- `services/checkout-api/data/menu-demo-2026-11-25.md` e il tipo `IsolatedDemoMenuSource` in `services/checkout-api/src/isolated-demo-menu.ts` per procedura e formato di importazione.
