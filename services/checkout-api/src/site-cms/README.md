# Gestione della landing

Contratto in @pizzaos/domain, flusso [F21](../../../../.agents/product-definition/flows/landing-cms.md). La landing accede a GET /v1/site e POST /v1/site/leads ed events con credenziale server derivata dal segreto di passaggio demo su un contesto separato. Accesso senza cookie, solo su origine configurata. Il browser non riceve la credenziale. Le immagini sono pubbliche per URL, con verifica del formato e ricodifica in WebP. Configurare PIZZAOS_SITE_MEDIA_ORIGIN con l’origine pubblica dell’API per domini diversi dal pilota.

Il CMS in /v1/pilot/platform/site è riservato alle email super admin della configurazione server. La versione zero usa il catalogo iniziale. Le versioni salvate sono immutabili e la pubblicazione avanza per revisione. Gli aggiornamenti editoriali acquisiscono il lock esclusivo condiviso in lettura con la registrazione. Si fondono solo le modifiche disgiunte. Le liste senza identificatore stabile e i riordini concorrenti richiedono confronto esplicito. La pubblicazione richiede le revisioni di bozza e sito confermate. Il ripristino resta privato fino alla successiva pubblicazione.

La console restituisce la prima pagina di storico e contatti. Le pagine successive richiedono il cursore before su /history o /leads. Stato e note del contatto sono protetti dalla revisione del record. In caso di timeout rileggere i dati prima di riprovare. Ogni richiesta pubblica ha una chiave di idempotenza e lo stesso identificativo con dati diversi genera conflitto. L’attribuzione è indicativa e non conferisce diritti. La registrazione è contata nella transazione di creazione, gli incassi derivano dai documenti saldati aggregati per registrazione.

Test PostgreSQL e percorsi HTTP in ../site-cms.contract.test.ts. Nessun tool MCP aggiunto.
