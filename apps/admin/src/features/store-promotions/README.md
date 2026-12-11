# Promozioni della sede

La feature espone `StorePromotionsPanel` e l’editor, alimentati da `StorePromotionsAdminApi` nella composizione Marketing. Elenco e bozze sono separati dai coupon e dalle campagne email. Il prodotto o Menu/Box collegato appartiene al catalogo pubblicato, anche da categorie nascoste; la composizione si modifica nel Menu.

L’editor usa il lifecycle pubblico `features/autosave` con expected/value per campo. I testi salvano al blur e le selezioni immediatamente; omissione conserva e null svuota. Conflitti conservano la bozza, scritture indipendenti sono preservate, e un esito incerto viene riletto prima di ritentare con le precondizioni originali. Un editor distinto per sede/promozione impedisce che risposte tardive modifichino un’altra risorsa. Pubblicazione esplicita solo dopo salvataggio confermato; una risposta persa viene riconciliata contro il pubblicato prima di ripetere.

L’anteprima mobile mostra banner o dettaglio, caption su due righe con ellissi, pallini a sinistra e link Visualizza promozioni a destra sulla stessa riga. L’immagine permette upload e punto focale; `MenuImageGenerator` dal contratto pubblico del catalogo riusa il lifecycle AI con percorso immagini adattabile. Il risultato viene applicato esplicitamente, senza sovrascrivere una foto cambiata durante la generazione.

Il trasporto same-origin è in `composition/api/store-promotions-api.ts`; autorizzazioni, condizioni economiche, periodo, sospensione e attivazioni appartengono al servizio. Nessun contenuto commerciale viene aggiunto come seed.

La scheda Visibilità consente di destinare un'offerta al **Cliente del mese**. L'editor aggiorna destinazione e presenza in home insieme. Il modello pubblicato è selezionabile nell'automazione e resta riservato. [Requisiti](../../../../../.agents/design/2026-12-11-customer-of-month/design.md).

I banner di categoria usano il selettore del menu pubblicato, il caricamento immagine e il punto focale. La visibilità nel menu si configura nella bozza. Dall’elenco, la promozione pubblicata avvia la preparazione di una campagna nell’editor Marketing. [Requisiti banner e campagne](../../../../../.agents/design/2026-12-11-promotion-campaigns/design.md).

Requisiti e casi limite: `.agents/design/2026-12-04-store-promotions/`. Le prove locali non attestano un deploy o una generazione online.
