# Clienti, campagne e piani

La pagina **Clienti** riusa la directory, le azioni personali e i contratti di autosalvataggio. Il servizio salva tag, Blacklist e Goldenlist per sede e account. Le campagne in Marketing filtrano la selezione esplicita per tag o Goldenlist. [Requisiti e contratti](../../../../../.agents/design/2026-12-11-customer-classification/design.md).

La feature operativa riceve `CustomerMarketingApi`, `CustomerPlansAdminApi` e `PromotionsApi` dalla composizione della scheda Marketing. La demo conserva le proprie simulazioni separate. L'entry pubblico esporta `CustomerMarketingPanel` e gli editor dei contratti commerciali.

La directory mostra soltanto clienti collegati alla sede e consente correzione assistita della nascita e assegnazione idempotente di coupon. I template personali generati non sono riproposti come coupon da assegnare. Le campagne manuali hanno bozza, destinatari espliciti o tutti gli idonei, coupon opzionale, data/ora, anteprima e conferma; gli esiti e la riconciliazione non avviano un invio alternativo alla cieca. La configurazione compleanno espone finestra e attivazione confermata. WhatsApp resta rinviato.

«Richiesta recensione Google» configura per sede il link HTTPS e l’attivazione, inizialmente disattivata, tramite `CustomerMarketingApi.reviewRequest` / `saveReviewRequest`. Il testo email approvato è fisso e consultabile. La richiesta riguarda consegna e ritiro all’orario configurato del giorno successivo (inizialmente 10:00) nel fuso sede, soltanto con consenso email promozionali e al massimo un invio riuscito ogni 180 giorni per cliente/sede. Disattivare impedisce nuove programmazioni; quelle pendenti conservano il link originale. Il servizio mantiene l’autorità su consenso, calendario, deduplica ed esiti provider.

L’editor recensioni riusa il lifecycle autosave con expected/value per i soli campi intenzionali: link al blur e interruttore immediato. Una risposta persa viene riconciliata con lettura prima del retry; campi indipendenti sono conservati, conflitti e letture tardive non sostituiscono le bozze o le precondizioni originali. Il pannello monta un editor distinto per sede e non presenta la configurazione precedente durante il cambio sede. Test `src/test/review-request.contract.test.tsx` per coda, conflitti, risposta persa, invalidazioni e cambio risorsa; i provider sono simulati.

Gli editor campagne, compleanno e piani usano il lifecycle pubblico `features/autosave`, con adapter a revisione, rebase dei soli campi compatibili, bozza conservata nei conflitti e riconciliazione dopo esito incerto. La creazione porta un `requestId` stabile. I campi di testo salvano al blur, le selezioni immediatamente; input incompleti restano bozza. Pubblicazione piani e invio campagne sono azioni esplicite dopo salvataggio, con precondizioni originali conservate. Il guard app-local protegge uscita e cambio editor; la composizione monta risorse distinte per sede.

I piani configurano prezzo/durata, formula, sconto e prodotti ammessi, con limite opzionale. Le offerte salvate diventano acquistabili soltanto dopo pubblicazione. I periodi acquistati si consultano separatamente; un rimborso produce successo solo quando il servizio lo conferma. Nessuna cifra o decisione commerciale è calcolata come autorevole nel browser.

Verifiche: `pnpm --filter @pizzaos/admin typecheck`, `lint`, `test`, `build`, più `pnpm architecture:check`. I test dei contratti di autosalvataggio sono distinti dai collaudi online con provider esterni.

## Campagne collegate

L’editor aperto da Promozioni precompila titolo e testo modificabili. La bozza salva l’ID promozione e i canali ammessi, che compaiono nell’anteprima e negli esiti. La conferma è esplicita e riusa la richiesta idempotente. Il servizio verifica la disponibilità alla data programmata e costruisce il link. [Flusso campagna](../../../../../.agents/product-definition/flows/customer-profile.md#campagne-collegate-alle-promozioni).

## Automazioni e orari

`CustomerMarketingAutomationEditor` configura inattività e coupon dopo ordine, selezionando modelli anche nascosti ed escludendo coupon personali già assegnati. Orari distinti per inattività, recensione e compleanno nel fuso sede. Coupon dopo ordine solo insieme alla richiesta recensione idonea; anteprima beneficio separata, non subordinato alla recensione. Registro esiti autorizzato per sede. API `automation`, `saveAutomation`, `automationDeliveries`; lifecycle autosave expected/value e risorsa distinta per sede. Test `src/test/marketing-automations.contract.test.tsx`; percorso browser `tests/e2e/customer-marketing.spec.ts`. [Regole](../../../../../.agents/product-definition/flows/customer-profile.md#coupon-automatici-per-inattività-e-dopo-ordine).

**Cliente del mese** configura il premio, il messaggio, la durata e l'orario per sede. Si può scegliere un modello di coupon oppure una promozione riservata pubblicata. L'editor riusa l'autosalvataggio expected/value e il registro mostra l'esito mensile e quello della notifica. Il servizio mantiene l'autorità sulla classifica, sull'idoneità e sull'assegnazione. Test `src/test/customer-of-month.contract.test.tsx`; [requisiti](../../../../../.agents/design/2026-12-11-customer-of-month/design.md).

[Piani acquistati e cassa](../../../../../.agents/product-definition/flows/t016-operazioni.md) distingue formula e prezzo del periodo dai singoli incassi da riconciliare su Stripe.
