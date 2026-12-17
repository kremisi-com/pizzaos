# Landing e catalogo

Il server legge la pubblicazione tramite GET `/v1/site`. La pagina applica le varianti visibili in base a un seme casuale nel cookie di sessione. Le sezioni nascoste e gli esperimenti archiviati sono esclusi. La configurazione “originale” ripristina le grafiche conservate in [home](../home/README.md). Il catalogo dedicato usa i dati dello stesso confronto dei piani.

La demo libera richiede solo i pass server e non crea un contatto. La registrazione è su admin con il piano scelto e l’attribuzione nell’URL, senza campi personali del modulo. Complete ha soltanto la lista d’attesa. Le richieste di contatto, dimostrazione personalizzata, catene e lista d’attesa passano al servizio tramite POST `/api/site/leads`. L’invio è esplicito, con consenso, e resta bloccato durante la conferma. In caso di risposta incerta il nuovo invio ripete lo stesso identificativo e i medesimi dati. Gli eventi sono separati in `/api/site/events` e non bloccano i percorsi commerciali.

La modalità `/?preview=1` accetta il messaggio `pizzaos:preview` soltanto dal frame genitore all’origine amministrativa configurata dopo `pizzaos:ready`. La bozza resta in memoria e non genera eventi di esperimento, richieste di contatto o pass. La landing non effettua scritture sulle impostazioni amministrative.

Nella hero corrente, l’intestazione e la sezione coprono almeno il viewport. Su schermi corti il contenuto può scorrere. In assenza di un’immagine CMS, la hero mostra dashboard, telefono e scheda di consegna originali senza simulazione. La modalità originale continua a sostituire l’intera sezione.

Le simulazioni usano dati e fotografie locali. Le animazioni visibili ripartono dopo tre secondi dall’ultimo fotogramma o dall’ultimo clic, senza barra di riproduzione. Il focus da tastiera sospende il ciclo. Con movimento ridotto si mostra la scena finale. Le dimostrazioni non eseguono pagamenti o chiamate AI.

Verifiche locali con `pnpm --filter @pizzaos/landing test` e `pnpm exec playwright test --config playwright.landing-poc.config.ts`. I test locali non certificano la pubblicazione online.
