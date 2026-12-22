# Landing e catalogo

Il server legge la pubblicazione tramite GET `/v1/site`. La pagina applica le varianti visibili in base a un seme casuale nel cookie di sessione. Le sezioni nascoste e gli esperimenti archiviati sono esclusi. La home usa le illustrazioni di [home](../home/README.md) e applica le varianti pubblicate a hero, AI e piani. Il catalogo dedicato usa i dati dello stesso confronto dei piani.

La home riporta asporto e domicilio nelle varianti della hero corrente. SEO, sottotitoli e FAQ seguono il CMS. Le indicazioni su Deliveroo, percorsi, tracking interno, stampa, display e suggerimenti nella presentazione usano gli identificativi del catalogo. Il JSON-LD deriva dalla medesima pubblicazione e include i canoni soltanto nella home con prezzi visibili. La lista d'attesa risulta indisponibile. Il confronto non espone i canoni.

La CTA Catene è sotto l’introduzione di Gestione catene. Usa il testo del CMS e apre il modulo con il numero di sedi quando il link è vuoto.

Accesso demo e contatto diretto usano il modulo originale tramite POST a `/api/demo-request`. La registrazione è su admin con il piano scelto e l’attribuzione nell’URL, senza campi personali del modulo. Complete ha soltanto la lista d’attesa. Le richieste di dimostrazione personalizzata, catene e lista d’attesa passano al servizio tramite POST `/api/site/leads`. L’invio è esplicito, con consenso, e resta bloccato durante la conferma. In caso di risposta incerta il nuovo invio ripete lo stesso identificativo e i medesimi dati. Gli eventi sono separati in `/api/site/events` e non bloccano i percorsi commerciali.

In /confronta-piani ogni categoria mostra prima le funzioni già incluse in almeno un piano disponibile. In ciascun gruppo le priorità di comparison-priorities.json si applicano per identificativo. Le funzioni principali precedono le altre, poi conta il piano minimo e a parità resta l’ordine del CMS. Il catalogo mantiene l’ordine pubblicato.

La modalità `/?preview=1` accetta il messaggio `pizzaos:preview` soltanto dal frame genitore all’origine amministrativa configurata dopo `pizzaos:ready`. La bozza resta in memoria e non genera eventi di esperimento, richieste di contatto o pass. La landing non effettua scritture sulle impostazioni amministrative.

Nella hero corrente, l’intestazione e la sezione coprono almeno il viewport. Su schermi corti il contenuto può scorrere. In assenza di un’immagine CMS, la hero mostra dashboard, telefono e scheda di consegna originali senza simulazione. La modalità originale continua a sostituire l’intera sezione.

La simulazione AI usa solo messaggi locali. Quando la sezione è visibile, il ciclo riparte dopo tre secondi senza barra di riproduzione. Il focus da tastiera sospende il ciclo. Con movimento ridotto si vede l’ultimo fotogramma. Le dimostrazioni non eseguono pagamenti o chiamate AI.

Verifiche locali con `pnpm --filter @pizzaos/landing test` e `pnpm exec playwright test --config playwright.landing-poc.config.ts`. I test locali non certificano la pubblicazione online.

## Pagine Tematiche

La route dinamica a un segmento legge la stessa pubblicazione per HTML, canonical, metadati social e WebPage. Gli indirizzi assenti restituiscono 404. La sitemap e il footer usano le pagine visibili. I collegamenti interni conservano gli UTM senza inserirli nel canonical. La demo usa il modulo comune. Il frame di anteprima riceve contenuti e ID dal CMS senza esporre bozze ai visitatori. I componenti interattivi ricevono le diciture del catalogo dalla pubblicazione, senza importare le pagine iniziali.

## Accettazione del ripristino

Home con hero a tutta altezza, conversazioni AI e simulazione locale della capacità (Player a quattro passaggi, pausa finale di tre secondi, fotogramma finale con movimento ridotto), illustrazioni e footer originali. Tabella fuori dalla home, accessibile su /confronta-piani soltanto con prezzi visibili. I pulsanti demo aprono il modulo originale. Il server valida dati e consenso, poi conferma il lead tramite /v1/site/leads prima di emettere i due pass. Contatti, attesa, catene e dimostrazione personalizzata non rilasciano pass. In anteprima sono escluse scritture e navigazioni esterne. Doppio invio e chiusura durante il salvataggio sono bloccati, una risposta incerta si riconcilia ripetendo la stessa richiesta idempotente. Il nuovo invio non deve sovrascrivere il contatto già confermato.

Nel deploy del pilota il comando Vercel fornisce esplicitamente le cinque
variabili pubbliche PIZZAOS_RELEASE_TARGET, PIZZAOS_ENVIRONMENT, LINK_ADMIN,
LINK_CLIENT e PIZZAOS_SERVICE_URL. Next le incorpora nella build ospitata.
Il caricamento del layout valida il profilo prima della promozione. Registrazione,
CMS e pass demo usano lo stesso profilo verificato. Le credenziali rimangono
solo a runtime. Le variabili locali per lo sviluppo restano configurabili.
