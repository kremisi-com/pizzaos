# Pagine Tematiche

## Requisiti e accettazione indipendente

F21, rischio critico per la pubblicazione concorrente del CMS. Otto pagine concordate per asporto, gestione ordini, forno, ordini online, consegne, delivery, AI e marketing. Ogni H1 e titolo SEO è approvato. Il visitatore trova dal footer solo le pagine pubblicate visibili, ciascuna con metadati e canonical propri, introduzione, sezioni illustrate, FAQ, collegamenti ad altre pagine visibili e accesso alla demo. Verificare su desktop e mobile, con accesso diretto senza JS e UTM. Pagina spenta o inesistente restituisce 404 e sparisce da sitemap, link, dati pubblici e pagine correlate. La home, i prezzi, i test A/B e le registrazioni restano invariati. Nessuna garanzia di citazione.

## Contratto

Il superadmin gestisce le pagine nella stessa bozza del sito. SiteContent.pages è obbligatorio nei salvataggi completi. Otto ID stabili, ciascuno con slug univoco a un segmento non riservato, visibilità, titolo, titolo SEO, descrizione, introduzione, sezioni ordinate con immagini e testo alternativo, FAQ ordinate, riferimenti per ID distinti e non autoreferenziali. Testo semplice. Immagini facoltative sotto /images/, HTTPS o HTTP su localhost e 127.0.0.1. Le versioni storiche prive del campo si leggono con le otto pagine iniziali nascoste, senza riscrivere il database. Nessuna attivazione implicita. Il servizio pubblico espone solo il sottoinsieme visibile e risolve i riferimenti tra pagine visibili.

Checkout API autorizza come per F21. Un salvataggio equivale a una versione sotto lock, previa verifica di revisione e contenuto iniziale. Si fondono campi disgiunti, conflitto sullo stesso campo o su liste anonime modificate in concorrenza. Ordine significativo per gli array, irrilevante per le chiavi. Il documento finale deve restare valido, anche dopo fusione. Omissione nei percorsi MCP conserva, null o rimozione di campi obbligatori sono invalidi. Pubblicazione dell'intera bozza vincolata alle due revisioni attese. Ripristino privato. Verificare scritture prive di permessi, revisione superata, collisione tra slug, perdita di risposta e ripristino.

## Progetto interno

Riutilizzare editor F21, immagini e anteprima nel frame con origine e sorgente verificate. Nessun salvataggio automatico o coda. Scritture bloccano le modifiche, cambio editor e smontaggio invalidano le risposte tardive. Nessun aggiornamento silenzioso delle precondizioni dopo conflitto. Rileggere prima di riprovare un esito incerto e confermare solo su riscontro coerente. Anteprima esclusa da indicizzazione, telemetria, uscite e invio di moduli. La landing legge la stessa pubblicazione per pagina, menu e SEO. Il contratto editoriale MCP riusa le stesse convalide, senza nuovi privilegi. Nessun cambiamento ai flussi economici.

## Verifiche e revisione

Prima dello sviluppo, accettazione indipendente sui percorsi F21. Revisione indipendente e specialistica sul diff rispetto a 42e6885a, poi nuove verifiche dopo le correzioni. Nessun rilievo bloccante residuo. Le prove includono il recupero di una risposta persa dopo modifiche disgiunte, liste riordinate, una revisione storica di oltre 440.000 byte, uno slug duplicato soltanto a fusione avvenuta e la visibilità dei riferimenti dopo un ripristino. Il documento può raggiungere 500.000 byte per ospitare le pagine iniziali mantenendo i due snapshot sotto 1 MiB.

I testi iniziali sono isolati nel servizio. La verifica locale dei chunk statici di sviluppo di tutte le app non ha trovato gli otto slug. Le nuove prove browser hanno intercettato un doppio metadato social e un clic troppo precoce durante il caricamento. Dopo la correzione sono passate tutte e nove le prove landing, incluse la navigazione mobile, la demo e l’anteprima di una bozza nascosta. Le prove locali non attestano la pubblicazione. Verificare a parte rilascio del pilota, revisione CMS e risposte pubbliche.
