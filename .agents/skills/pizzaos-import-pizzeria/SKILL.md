---
name: pizzaos-import-pizzeria
description: Importa menu e promozioni tramite il server MCP PizzaOS, uniforma le immagini con AI e pubblica il sito cliente quando richiesto. Per una sede pilota destinata alle prove della pizzeria, completa il collaudo degli ordini in sandbox.
---

# Importare una pizzeria in PizzaOS

Usa il server MCP PizzaOS per l'importazione, la generazione delle immagini, le anteprime, la pubblicazione e la verifica iniziale. Per una sede pilota da far provare alla pizzeria, prosegui poi dal pannello Admin e dal sito cliente come descritto nel collaudo sandbox. Consulta file, foto, PDF o siti esterni soltanto per ricavare i dati della fonte. Per una richiesta di piano, trascrizione o aggiornamento della skill fermati al deliverable richiesto.

## Sede e fonte

1. Chiama `capabilities` e `store_search`. Dopo aver identificato la sede, ripeti `capabilities` con `storeId` e rileggi `store_read`. Verifica ambiente test, sede esatta, ordini disattivati e capacità del percorso richiesto. Se manca un tool, l'autorizzazione o l'accesso, indica il passaggio bloccato e conserva gli ID ottenuti. Per collegare il server usa la [procedura MCP del pilota](../../../services/checkout-api/mcp-pilot.md).
2. Come prima configurazione analizza i colori visibili della fonte e imposta la palette. Usa `store_create` con la palette quando serve una sede nuova, oppure `store_profile_save` con la revisione corrente per una sede esistente. Rileggi i colori prima di preparare il menu perché il generatore usa la palette della sede. Per l'indirizzo usa `store_address_search` e salva la conferma della sola corrispondenza verificata. Distingui il contatto pubblico dall'accesso Admin. Chiama `store_operator_grant` soltanto dopo richiesta esplicita con email e sede.
3. Trascrivi identità, orari documentati, categorie e ordine, nomi, ricette dichiarate, prezzi, dimensioni, impasti e supplementi. Mantieni i nomi visibili della fonte. Chiedi ad Andrea solo i nomi o i valori obbligatori che restano da scegliere. Dosi e scorte ignote restano non tracciate. Gli allergeni non dichiarati restano da verificare. Da un'altra sede PizzaOS acquisisci i contenuti tramite letture MCP autorizzate e ricrea riferimenti a media e Magazzino nella destinazione. Escludi dati operativi e accessi.

## Menu e immagini dei prodotti

- Usa `menu_read` e `store_read` per ricavare le revisioni. Prepara il manifest con ID tecnici stabili e usa `menu_import_preview` per confrontare il risultato con la fonte. Applica lo stesso manifest con `menu_import_apply` e l'impronta ricevuta. Dopo un esito incerto consulta `menu_import_status` con la chiave originale prima di inviare di nuovo. In caso di conflitto rileggi e rigenera l'anteprima. Usa la bozza persistita per la generazione.
- Genera una foto AI **per ogni prodotto**. Quando esiste una foto autorizzata pertinente, usala sempre come riferimento. Riusa il suo ID se appartiene alla sede o carica l'originale con `image_upload` e `authorized: true` in JPEG, PNG o WebP fino a 2 MiB. Passa quell'ID come `sourceImageId` a `image_generation_start`. Per una voce priva di foto usa i dati del prodotto e ometti `sourceImageId`. L'originale serve come riferimento e la versione da applicare alla demo è quella generata e verificata.
- Usa `image_generation_start` con `storeId`, `draftId`, `productId`, UUID stabile come `requestId` e indicazioni fotografiche coerenti per tutta la sede. Uniforma luce, sfondo, inquadratura e trattamento cromatico alla palette. Preserva ingredienti, forma, formato, porzione, confezione ed etichetta dell'originale. Per bibite generiche evita marchi inventati. Evita testi aggiunti, guarnizioni e ingredienti estranei alla fonte.
- Usa `image_generation_latest` per riconoscere una richiesta già avviata per quel prodotto e bozza. Riusa una richiesta soltanto se corrisponde al riferimento e alla lavorazione corrente. Recupera con `image_generation_read` usando l'UUID originale e lascia concludere `queued` e `running`. Per un esito incerto rileggi prima di decidere un nuovo tentativo. Quando lo stato è `succeeded`, controlla l'immagine con `image_read` e applica il suo `imageId` con `menu_photo_apply` sulla revisione corrente. Se nel frattempo la foto è cambiata, rileggi prima di sostituirla. Mantieni traccia di originale, richiesta e risultato per ogni elemento.

## Promozioni e immagini dei banner

- Per un sito cliente autorizzato, verifica il menu con `menu_read` e `menu_publication_preview`, poi usa `menu_publish` con revisione, eventuale `promotionRevision` e conferma esplicita. Il collegamento della promozione richiede il prodotto nel catalogo pubblicato. Per una demo in bozza, conserva i dati dei banner in sospeso fino alla pubblicazione del menu.
- Usa `promotion_list` per ritrovare le promozioni, `promotion_create` con chiave stabile se la bozza manca e `promotion_save` con patch `expected` / `value` per titolo, descrizione, prodotto pubblicato, prezzo e `inHome`. Conserva le condizioni preesistenti quando la richiesta riguarda solo le immagini.
- Genera una foto AI **per ogni promozione inclusa**, anche quando ha già una foto. Usa come `sourceImageId` la foto di quella promozione, se autorizzata. Se la foto proviene dal sito esterno, caricala prima con `image_upload`. In assenza di una foto del banner, usa come riferimento la foto autorizzata del prodotto collegato se disponibile. Altrimenti genera dai dati. Usa lo stesso stile delle foto prodotto e mantieni il soggetto riconoscibile anche nel ritaglio del banner.
- Usa gli strumenti di generazione MCP con `draftId` impostato a `offer:<promotionId>` e `productId` uguale al prodotto già salvato nella bozza promozionale. Questo instrada la richiesta al contesto della promozione. Recupera, controlla e verifica la foto con lo stesso flusso dei prodotti. Applica il risultato con `promotion_save`, usando la patch `changes.imageId` dal valore atteso all'ID generato. Lascia intatta l'immagine precedente finché il risultato non è verificato. Se il runtime distribuito non supporta il contesto `offer:`, segnala la capacità MCP mancante.
- Su autorizzazione esplicita usa `promotion_publish` con la revisione riletta. Dopo una risposta incerta usa `promotion_list` prima di ripetere una scrittura. Il menu va pubblicato prima dei banner collegati.

## Consegna

- Rileggi `menu_read` e `promotion_list` per controllare conteggi, immagini salvate, prezzi, varianti e banner in home. Conserva gli ID confermati per riprendere da un risultato parziale.
- Quando è richiesto un link condivisibile, assegna il sottodominio esplicitamente autorizzato con `store_profile_save` e `confirmSubdomain: true`, se manca. Esegui `storefront_verify` con l'ID del menu pubblicato e tutti gli ID dei banner attesi. Consegna il suo URL solo dopo che la verifica anonima ha confermato sede, menu, banner e ordini disattivati. Descrivi il controllo per ciò che attesta. Lo strumento non esegue un collaudo visivo a misure mobile e desktop.

## Collaudo sandbox delle sedi pilota

Per le sedi pilota create copiando un menu e destinate alle prove delle pizzerie, completa la verifica iniziale con ordini sospesi, poi abilita **Accetta nuovi ordini** nel Profilo della sede in Admin. Controlla dal sito cliente che i prodotti si aprano e verifica che ci siano fasce orarie prenotabili. Per una demo da mostrare, mantieni gli ordini sospesi.

1. Inizia con un ordine cliente di prova per **ritiro in pizzeria** e pagamento in **contanti**. Verifica che compaia negli Ordini della sede in Admin e portalo fino al completamento. Controlla lo stato finale lato cliente.
2. Prima di configurare la consegna chiedi ad Andrea raggio massimo, costo e minimo d'ordine. Se delega la scelta dei valori pilota, usa come punto di partenza 3 km, 2,50 € di consegna e 15 € di minimo sui prodotti e indica i valori applicati. Impostali in **Profilo → Zone di consegna**.
3. Prova la consegna con carta Stripe in modalità test e un indirizzo nella zona configurata. Verifica la ricezione in Admin, l'assegnazione a un rider di prova e il completamento visibile al cliente. Usa account di prova e annota gli ID e l'esito degli ordini, le notifiche osservate e gli eventuali passaggi ancora da verificare prima di presentare la sede come pronta.
