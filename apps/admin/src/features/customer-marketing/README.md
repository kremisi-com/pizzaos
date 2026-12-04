# Clienti, campagne e piani

La feature operativa riceve `CustomerMarketingApi`, `CustomerPlansAdminApi` e `PromotionsApi` dalla composizione della scheda Marketing. La demo conserva le proprie simulazioni separate. L'entry pubblico esporta `CustomerMarketingPanel` e gli editor dei contratti commerciali.

La directory mostra soltanto clienti collegati alla sede e consente correzione assistita della nascita e assegnazione idempotente di coupon. I template personali generati non sono riproposti come coupon da assegnare. Le campagne manuali hanno bozza, destinatari espliciti o tutti gli idonei, coupon opzionale, data/ora, anteprima e conferma; gli esiti e la riconciliazione non avviano un invio alternativo alla cieca. La configurazione compleanno espone finestra e attivazione confermata. WhatsApp resta rinviato.

Gli editor campagne, compleanno e piani usano il lifecycle pubblico `features/autosave`, con adapter a revisione, rebase dei soli campi compatibili, bozza conservata nei conflitti e riconciliazione dopo esito incerto. La creazione porta un `requestId` stabile. I campi di testo salvano al blur, le selezioni immediatamente; input incompleti restano bozza. Pubblicazione piani e invio campagne sono azioni esplicite dopo salvataggio, con precondizioni originali conservate. Il guard app-local protegge uscita e cambio editor; la composizione monta risorse distinte per sede.

I piani configurano prezzo/durata, formula, sconto e prodotti ammessi, con limite opzionale. Le offerte salvate diventano acquistabili soltanto dopo pubblicazione. I periodi acquistati si consultano separatamente; un rimborso produce successo solo quando il servizio lo conferma. Nessuna cifra o decisione commerciale è calcolata come autorevole nel browser.

Verifiche: `pnpm --filter @pizzaos/admin typecheck`, `lint`, `test`, `build`, più `pnpm architecture:check`. I test dei contratti di autosalvataggio sono distinti dai collaudi online con provider esterni.
