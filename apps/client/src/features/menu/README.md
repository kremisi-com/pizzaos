# Menu

I collegamenti principali operativi verso carrello e gruppo usano navigazione client, conservando il ciclo dati della composizione. `OrderingCover.profilePending` mantiene l'icona account visibile ma non navigabile durante la verifica iniziale: non presume una sessione ospite. Le feature continuano a ricevere catalogo e port pubblici dalla composizione.

`MenuProductConfigurator` è l'entry pubblico del configuratore condiviso con le promozioni. `quantityLimit` limita la nuova configurazione a una unità; `unitPrice` adatta soltanto il prezzo mostrato dopo la risoluzione originale, preservando la validità delle alternative con variazioni negative. L'autorizzazione ai prodotti nascosti e il prezzo applicato restano del servizio tramite attivazione, senza modificare la normale disponibilità del menu.

Il catalogo operativo applica la policy della sede per scorte zero: prodotti ordinabili, prodotti disabilitati con **Esaurito**, oppure prodotti assenti. `IndividualProduct.soldOut` distingue esaurimento e indisponibilità manuale (**Non disponibile**). Opzioni e abbinamenti arrivano già filtrati dal servizio. Scorte null non limitano gli acquisti; non vengono mostrati gli avvisi riservati all’admin. Test: `src/test/stock-policy.test.tsx` e `pnpm exec playwright test --config playwright.stock-policy.config.ts` dalla root.


Owns customer menu browsing: sections, visible product availability, and slot presentation. `MenuScreen` accepts an optional initial section and group-order mode; the menu view model derives display states from shared domain data.

The client demo state supplies the menu and products. Product customization owns selection rules and prices; this module only uses those choices for the browsing preview. It does not own cart persistence or checkout.

Run `pnpm --filter @pizzaos/client test` for menu screen and view-model coverage.

## Menu operativo

Verifica locale della rimozione: lint, typecheck e 207 test client superati. Build e percorso browser completo restano bloccati dalle modifiche concorrenti al flusso gruppo (contratto `GroupCreate` e sintassi del servizio); menu, dettaglio e carrello sono stati verificati nel browser con contesto individuale fissato nel test. Il checkout è coperto dal test di componente. Nessuna nuova evidenza online.

Le avvertenze generali del menu (`kitchenNotice`) non sono visualizzate nel client, anche se presenti nel catalogo pubblicato: menu, dettagli e configuratori, carrello e checkout le omettono. I dati salvati restano conservati dal servizio; ingredienti, allergeni, tracce e avvisi legati alle preferenze continuano a seguire la composizione. Copertura: `src/test/menu-kitchen-notice.test.tsx`, `src/test/individual-cart.test.tsx` e `tests/menu-ordering/menu-kitchen-notice.spec.ts`.

Il menu operativo e la telemetria usano `customerMenuSections` del dominio per mostrare le combinazioni visibili una sola volta nella prima categoria **Pizza custom**, senza cambiare le assegnazioni del catalogo.

Quando è visibile una sola sezione, il suo titolo è nascosto per evitare un'intestazione ridondante sotto «Il menu». Con più sezioni visibili restano i titoli delle categorie e la relativa navigazione; le descrizioni delle sezioni restano visibili anche con una sola sezione.

L'ordine individuale e di gruppo ricevono lo stesso catalogo pubblico della sede. Il menu mostra sezioni, disponibilità e foto statiche, apre il dettaglio dei prodotti semplici e il configuratore per le scelte richieste. Il configuratore e il carrello presentano importo e informazioni alimentari della composizione. Il preventivo del servizio rimane autorevole.

Il menu non mostra il nome del menu pubblicato, l’introduzione generica né il pannello allergeni/preferenze con filtro. Le preferenze dell'account sono gestibili da `/ordina/profilo`; la composizione fornisce `FoodPreferencesApi`. Il client non le inserisce nelle righe o nelle richieste di ordine e distingue ingredienti, possibili tracce e dati da verificare.

Le voci con identità pizza aprono `LivePizzaEditor` attraverso l'interfaccia pubblica della feature customization, condivisa tra aggiunta individuale, gruppo e modifica della riga. Il dettaglio mantiene presentazione e sezioni del PoC; i panini condividono struttura e controlli, mentre gli altri prodotti usano il configuratore generico.

Il menu operativo presenta categorie e prodotti subito dopo «Il menu», senza introduzione, anteprima grande o scelte preventive di impasto/base. Le card usano la composizione standard del singolo prodotto. L'impasto si sceglie nel dettaglio della pizza e, quando abilitato nella configurazione comune del menu, del panino; i prodotti ordinari aprono il dettaglio generico con conferma dell’aggiunta. Le scelte valgono per la singola riga e non vengono condivise con le successive pizze. Modificare una riga conserva selezioni, quantità e note; un'opzione esaurita richiede correzione prima dell'aggiunta. Catalogo, prezzi e immagini provengono dai dati pubblicati; il preventivo del servizio resta autorevole.

Le schede del menu mostrano solo i nomi degli ingredienti della composizione standard sotto la descrizione, separati da virgole e senza etichette o avvisi alimentari. Se non ci sono ingredienti, la riga non viene mostrata. Dettaglio e carrello mantengono le informazioni alimentari.

Le card del menu operativo mostrano il prezzo in alto a destra, allineato al titolo, senza pulsante +. L'intera card apre il dettaglio o il configuratore previsto dal prodotto, anche da tastiera; prodotti non disponibili e ordinazione disabilitata non attivano azioni. Gli abbinamenti non compaiono nelle card: sono disponibili soltanto dentro le schede prodotto.

## Tipi di prodotto e Menu a fasi

Le righe con opzioni rimosse o esaurite usano il [recupero con conferma unica](../../../../../.agents/product-definition/flows/menu-ordering.md#recupero-delle-personalizzazioni-obsolete): proposta locale, avviso, prezzo corrente e **Conferma modifica**, senza reset globale. Chiudere non salva. Gruppi obbligatori e fasi invalide richiedono una scelta esplicita; righe con tutte le opzioni eliminate restano correggibili. Test: `src/test/customization-recovery.test.tsx` e browser `tests/e2e/individual-cart.spec.ts`.

Pizza e Panino condividono il configuratore; Panino non offre impasti/formati. Box usa gruppi con cardinalità e ripetizioni. Menu apre una scheda a pagina intera con sezioni espandibili per fase. Scegliere un prodotto apre la sua scheda dedicata alla fase; **Aggiungi al menu** conferma la scelta e apre la successiva solo alla prima conferma. Modifiche/sostituzioni tornano alla stessa fase. Il nome col pennino e **Personalizza Scelta**, visibili anche a fase chiusa, riaprono rimozioni e note. Annullare la scheda figlia conserva la precedente scelta confermata oppure lascia vuota la fase nuova. Solo Pizza/Panino consentono rimozioni, gli altri prodotti solo note. Impasto consigliato (standard se assente) e formato standard sono automatici; nessun extra. Supplemento zero vuoto; variazioni positive/negative visibili e Incluso/Escluso ingredienti invariato. Il totale fisso più variazioni e la CTA finale dipendono dalle fasi confermate e valide, senza sommare listini delle portate. Note finali e personalizzazioni per fase sono indipendenti, anche ripetendo lo stesso prodotto. Il flusso è condiviso con gruppo e aggiunte. `mealSelections` distingue composizioni nello storage e nell'accorpamento; gli snapshot ordine conservano fasi e note. Verifiche: `src/test/meal-editor.test.tsx` e [flusso corrente](../../../../../.agents/product-definition/flows/menu-ordering.md#schede-prodotto-abbinamenti-e-comandi-delle-fasi).

Gli abbinamenti disponibili sono mostrati solo nel dettaglio; su Pizza e Panino seguono Extra, prima delle note. Aggiungerli conserva la composizione aperta; quelli con scelte richiedono configurazione nella propria scheda. Copertura browser: `tests/menu-ordering/product-detail-consistency.spec.ts`.

`MealConfigurationDialog` appartiene a customization ed è consumato tramite il suo entry point pubblico. Gli abbinamenti del Menu completo seguono tutte le fasi e precedono le note finali; non eredita quelli dei prodotti scelti. Un abbinamento aggiunge una riga separata senza azzerare le fasi. Test: `meal-editor.test.tsx`, `customization-recovery*.test.tsx`, `tests/menu-ordering/product-detail-consistency.spec.ts` e `product-types.spec.ts`.

L'entry pubblico espone `OrderingCover`, `OrderingMenuHeader` e `MenuCartEntry`: individuale e gruppo condividono copertina, intestazione e accesso al carrello durante lo scorrimento. La composizione passa la destinazione del gruppo e il conteggio dei soli prodotti personali; dati e permessi del gruppo restano nel loro proprietario.

`OrderingCover` riceve anche l'identità della sede dal catalogo e presenta il suo logo tramite il componente pubblico locale `StoreLogo` della feature identità. Senza riferimento o in caso di errore immagine mostra PizzaOS. Il POC non passa l'identità reale. [Configurazione e verifiche](../../../../../.agents/product-definition/flows/store-configuration.md#logo-della-sede).

Nella copertina il logo caricato riempie l'intero riquadro con `object-fit: cover`, centrato di default e ritagliato ai bordi arrotondati. Il Profilo admin configura sfondo, posizione e zoom della finestra 184:63; preview e client mostrano lo stesso ritaglio senza alterare il file. Il riquadro conserva le dimensioni precedenti. Accesso mostra l'intero ritaglio configurato nel proprio spazio; senza crop esplicito conserva l'immagine completa. PizzaOS di fallback mantiene le proporzioni complete. Verifica browser: `pnpm exec playwright test --config playwright.store-logo-presentation.config.ts`.

`MenuCartEntry` usa lo sfondo blu del logo tramite `--pizzaos-brand-navy` e testo bianco, condivisi dal menu individuale e di gruppo. Il testo mantiene il colore di contrasto anche quando gli stili dei link della pagina vengono caricati dopo quelli del componente. La regressione browser in `tests/e2e/individual-cart.spec.ts` riordina il foglio reale della pagina e verifica il colore su mobile e desktop, il ritorno dal carrello e il reload.

`OrderingMenuHeader` permette di omettere le azioni iniziali con `showActions={false}`. Il menu del gruppo attivo usa questa opzione e presenta il contesto e il cambio modalità nella feature gruppo; il menu individuale mantiene **Sfoglia il menu** e **Ordine di gruppo**.


Le card rispettano `showRecipeInMenu`: false nasconde la riga ingredienti, true o campo assente la mostrano se non vuota. Dettaglio, allergeni e composizione restano disponibili. La scelta arriva dal menu pubblicato ed è comune a ordine individuale e gruppo. Test: `src/test/operational-menu-ingredients.test.tsx`.

## Composizione Box e Menu

Nel riepilogo dei carrelli individuale e gruppo le Box mostrano il titolo della riga una sola volta e i prodotti senza ripetere i nomi dei gruppi. Un ingrediente che coincide con il nome del prodotto viene omesso dal dettaglio; ingredienti distinti, quantità, personalizzazioni, variazioni di prezzo e note cucina restano visibili. Le fasi Menu conservano le proprie etichette. Copertura: `src/test/box-summary.test.tsx` e `tests/menu-ordering/box-editor.spec.ts`.

La stessa presentazione compatta vale dopo la verifica disponibilità nel checkout individuale e gruppo: il riepilogo condiviso usa il tipo del prodotto dal catalogo e conserva i dati autorevoli del preventivo. Copertura negli stessi test, inclusa la transizione carrello → checkout → riepilogo verificato.

Verifica locale del riepilogo compatto: lint, typecheck, build isolata e browser `box-editor.spec.ts` superati. I tre test dedicati passano anche nella suite completa; cinque altri test falliti nella prima esecuzione passano nella riesecuzione dei sei file coinvolti (40 test). Nessuna nuova verifica online.

Entrambi referenziano prodotti pubblicati del catalogo e usano `resolveMealComposition` per stime e dettagli. `MenuLineEditor` instrada Box al configuratore pubblico della customization; `MealCompositionDetails` mostra quantità e variazioni complessive per prodotto. L’identità della riga include quantità delle scelte, rimozioni e note. Il Menu conserva il percorso a fasi; la Box conserva gruppi multipli/ripetibili e inclusi fissi. Le vecchie Box dal Magazzino richiedono riconfigurazione del ristorante. Test `catalog-boxes.test.tsx` e browser `box-editor.spec.ts` / `product-types.spec.ts`. [Flusso](../../../../../.agents/product-definition/flows/menu-ordering.md#configurazione-box).

Le categorie `hidden` e le card `standaloneAvailable: false` non entrano nella navigazione pubblica. Un menu gestito senza categorie visibili resta vuoto, senza fallback a `products`. `MenuLineEditor` blocca la conferma singola anche dopo aggiornamento del catalogo; `lineIssue` segnala la riga nel carrello senza rimuoverla. I componenti nascosti rimangono risolvibili e selezionabili nei Box/Menu. Test `hidden-menu-categories.test.tsx` e browser `hidden-menu-categories.spec.ts`; [regole](../../../../../.agents/product-definition/flows/menu-ordering.md#categorie-non-visibili).

`OrderingCover` presenta **Informazioni sul locale** prima del profilo quando riceve una sede. Il collegamento conserva l'identificativo in `/ordina/informazioni?sede=<id>` ed è disponibile anche agli ospiti. La pagina appartiene a `store-information`; la demo senza sede non mostra il link.

`OrderingCover` usa `IndividualStore.headerImageId` per la copertina personalizzata della sede, ricevuta dal catalogo pubblico. Campo assente/null conserva la foto predefinita esistente. La copertina è condivisa dai menu individuale e gruppo. Test: `src/test/store-header.test.tsx`.

Le schede operative mostrano in alto la foto pubblicata dell’articolo, se presente, tramite `ProductDetailCover` della customization. Il contenuto bianco con angoli arrotondati si sovrappone alla foto; senza foto o in caso di errore il layout resta privo di copertina. Il comportamento comprende modifica dal carrello e scelte interne di Box/Menu, nei flussi individuale e gruppo.


Le schede dei prodotti semplici non mostrano note cucina o fascia centrale giallina: ingredienti sotto la descrizione, fondo bianco e contatore da 1 a 100 accanto al prezzo totale. Un solo bordo separa i comandi dal contenuto; senza opzioni, informazioni alimentari o abbinamenti non rimane una fascia vuota tra intestazione e comandi. La conferma salva le porzioni selezionate; la chiusura scarta le modifiche. In modifica conserva le note esistenti senza campo di inserimento. Il comportamento è condiviso da individuale e gruppo; gli altri tipi e le scelte interne conservano i propri controlli. Le card non mostrano «Quantità max disponibile: X». Disponibilità e preventivo rimangono verificati dal servizio. Copertura: `src/test/operational-menu-card.test.tsx`, `src/test/live-pizza-editor.test.tsx`, `src/test/product-detail-cover.test.tsx` e `tests/menu-ordering/menu-card.spec.ts`.

Verifica locale di questo intervento: lint, typecheck, build isolata e i due scenari browser `menu-card.spec.ts` superati; 42 test mirati superati. La suite completa ha superato 420 test su 421 nella prima esecuzione; il solo test di pagamento in timeout durante il caricamento della sede è passato nella riesecuzione dedicata (2 test). Il test aggiunto sul limite quantità è incluso nei 42 mirati. Nessuna nuova verifica online.

L’icona persona della copertina è visibile anche agli ospiti e apre il login con nome accessibile «Accedi»; per gli account autenticati apre il profilo con «Apri profilo». `OrderingMenuHeader` non presenta più il link testuale di accesso. La composizione dei menu individuale e gruppo fornisce destinazione ed etichetta in base alla sessione. [Flusso accessi](../../../../../.agents/product-definition/flows/identity-and-access.md).

Verifica locale dell’accesso dalla copertina: lint, typecheck, build isolata, suite client (432 test), due casi aggiunti del menu gruppo e scenario browser ospite/autenticato superati. Nessuna nuova verifica online.


`FoodPreferenceEditor`, consumato anche dal profilo, presenta gli allergeni in pillole selezionabili a due colonne e Salva/Cancella affiancati con uguale larghezza. Un account senza preferenze parte senza selezioni; i valori salvati vengono ripristinati. La grafica segue i controlli ingredienti, mantenendo FoodPreferencesApi e il salvataggio esplicito esistenti. [Comportamento e copertura browser](../../../../../.agents/product-definition/flows/customer-profile.md#selezione-delle-intolleranze).
