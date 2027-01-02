# Gestione della landing

Contratto in @pizzaos/domain, flusso [F21](../../../../.agents/product-definition/flows/landing-cms.md). La landing accede a GET /v1/site e POST /v1/site/leads ed events con credenziale server derivata dal segreto di passaggio demo su un contesto separato. Accesso senza cookie, solo su origine configurata. Il browser non riceve la credenziale. Le immagini sono pubbliche per URL, con verifica del formato e ricodifica in WebP. Configurare PIZZAOS_SITE_MEDIA_ORIGIN con l’origine pubblica dell’API per domini diversi dal pilota.

Il CMS in /v1/pilot/platform/site è riservato alle email super admin della configurazione server. La versione zero usa il catalogo iniziale. Le versioni salvate sono immutabili e la pubblicazione avanza per revisione. Gli aggiornamenti editoriali acquisiscono il lock esclusivo condiviso in lettura con la registrazione. Si fondono solo le modifiche disgiunte. Le liste senza identificatore stabile e i riordini concorrenti richiedono confronto esplicito. La pubblicazione richiede le revisioni di bozza e sito confermate. Il ripristino resta privato fino alla successiva pubblicazione.

La console restituisce la prima pagina di storico e contatti. Le pagine successive richiedono il cursore before su /history o /leads. Stato e note del contatto sono protetti dalla revisione del record. In caso di timeout rileggere i dati prima di riprovare. Ogni richiesta pubblica ha una chiave di idempotenza e lo stesso identificativo con dati diversi genera conflitto. L’attribuzione è indicativa e non conferisce diritti. La registrazione è contata nella transazione di creazione, gli incassi derivano dai documenti saldati aggregati per registrazione.

Test PostgreSQL e percorsi HTTP in ../site-cms.contract.test.ts. Il [contratto editoriale MCP](../../mcp-pilot.md#accesso-editoriale-della-landing) riusa lo stesso servizio per Codex con consenso e superadmin. Non espone contatti commerciali, note, autori o metriche.

## Pagine Tematiche

Ogni snapshot completo comprende pages con otto ID in ordine fisso. Un documento storico privo del campo riceve in lettura le bozze nascoste. La versione salvata può occupare fino a 500.000 byte per lasciare spazio alle pagine e permettere l'invio di due versioni in una richiesta da 1 MiB. Il salvataggio valida anche il risultato della fusione sotto lock, inclusi unicità degli indirizzi, riferimenti e descrizioni delle immagini. Le immagini ammettono percorsi sotto /images/, HTTPS e HTTP locale in sviluppo. La risposta pubblica esclude pagine nascoste e relativi riferimenti. Usare la lettura autenticata come base per la scrittura.

## Contatti pubblici

POST /v1/site/leads richiede proxy autorizzato e requestId stabile. Per contact basta un recapito email o telefonico, nome e messaggio possono essere vuoti. Per gli altri tipi restano obbligatori nome ed email. Campi opzionali omessi non hanno valore, null non è ammesso. La transazione inserisce contatto e attribuzione insieme. Stesso ID e contenuto confermano la richiesta senza riscrivere note, stato o metriche. Contenuto diverso restituisce 409. Dopo il commit solo il primo inserimento notifica il destinatario configurato dal server, con un secondo tentativo in caso di errore o timeout. La mail non è transazionale e può arrivare due volte o mancare in caso di arresto o guasto persistente. Nessun dato del modulo nei log. La conferma riguarda il salvataggio, indipendentemente dalla mail.

In Produzione pubblica Vercel il servizio usa SMTP_URL e AUTH_EMAIL_FROM solo per notificare info@pizzaos.app. Ignora KREMISI_MAIL_ENDPOINT e non usa il recapito del CMS per instradare i dati. Nessuna intestazione deriva dal modulo. Secondo tentativo SMTP solo in caso di mancato invio certo, mai dopo un esito ambiguo. Il Pilota mantiene KREMISI_MAIL_ENDPOINT con default Vercel https://api.kremisi.com/pizzaos-mail.php. In locale e anteprima senza endpoint non si inviano email. Timeout di due secondi per tentativo.

La notifica usa il contenuto inserito da recordLead. Il messaggio distingue tipo di richiesta, nome pizzeria e provenienza sul sito. Traduce i pulsanti noti della landing e omette quelli sconosciuti. Sorgente, mezzo e campagna provengono dall’attribuzione salvata e compaiono solo se valorizzati. Restano indicazioni dichiarate dal browser. Il servizio di posta conserva la gestione di intestazione, mittente e destinatario.

Il profilo Sandbox simulato espone esclusivamente saveSandboxLead.
Accetta i sei campi del modulo demo, controlla il consenso e riusa la
transazione idempotente senza attribuzione o invio. La chiave server
PIZZAOS_SITE_PROXY_SECRET è distinta dagli inviti e dal proxy delle app.
Non espone il CMS o la lettura delle richieste. [Flusso F21](../../../../.agents/product-definition/flows/landing-cms.md).
