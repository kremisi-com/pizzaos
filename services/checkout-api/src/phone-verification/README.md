# Verifica telefono account

Owner di richieste SMS/WhatsApp e prove consumate nelle transazioni contatto/profilo. POST `/v1/pilot/phone-verifications`, GET `/:id`, POST `/:id/check`; identità dalla sessione, mai dal payload. Contratti pubblici in `@pizzaos/domain`. Meta Cloud API invia WhatsApp, Twilio Verify gestisce SMS. Nessun provider simulato nel runtime.

## Configurazione server

SMS: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID`. Il runtime invia solo SMS tramite Twilio; `TWILIO_VERIFY_CHANNELS` non seleziona più i canali.

WhatsApp: `META_WHATSAPP_ACCESS_TOKEN`, `META_WHATSAPP_PHONE_NUMBER_ID`, `META_WHATSAPP_AUTH_TEMPLATE`, `META_WHATSAPP_API_VERSION`, `PHONE_VERIFICATION_OTP_SECRET` (almeno 32 byte). Versione Graph esplicita, template autenticazione approvato in italiano (`it`) con pulsante Copia codice. Nessun default di credenziali, versione o nome template. Il digest HMAC-SHA256 del codice a sei cifre è legato all'ID prova; il codice in chiaro esiste soltanto durante l'invio e non viene persistito o registrato. Meta non controlla il codice: il backend valida digest/scadenza/tentativi atomicamente.

Il superadmin configura separatamente `meta_whatsapp` e `twilio_sms`: modalità, allowlist, budget e costo prudenziale. I conteggi account/numero/rete sono condivisi; ciascuna richiesta rispetta la soglia del canale scelto. Budget attribuito tramite integration_id, provider persistito per riconciliare lo storico correttamente. Entrambe le nuove integrazioni partono disattivate. Il collaudo usa servizi reali e destinatari autorizzati, non una simulazione gratuita.

## Lifecycle e concorrenza

RequestId deduplica gli invii e conserva la riserva dopo esito incerto. Cooldown condiviso di 60 secondi, validità dieci minuti, cinque controlli. Nuova richiesta ammessa e sostituzione (`superseded`) delle prove precedenti non consumate avvengono insieme sotto lock account, prima dell'invio esterno. Digest precedenti eliminati; una risposta tardiva non ripristina la prova. I limiti riguardano anche richieste sostituite e incerte.

WhatsApp incerto resta controllabile con il codice ricevuto; dopo scadenza la vista indica expired. Nessuna ricevuta di consegna approva il telefono. Un retry identico non reinvia. Twilio mantiene claim per 30 secondi e timeout di otto secondi; una lettura autorevole riconcilia il controllo interrotto. Il 404 Twilio non prova fallimento, scadenza o successo. L'eventuale riuso del PIN da parte di Twilio non riabilita le prove PizzaOS sostituite.

Consumo della prova nella stessa transazione account del salvataggio, con baseline e scadenza originali. Nuovi checkout validati da `ordering.ts`; legacy e recuperi già avviati preservati. Migrazione esplicita e ripetibile, senza ripetere il backfill legacy; applicare `pnpm migrate` prima del runtime. [Flusso](../../../../.agents/product-definition/flows/platform-integrations.md#verifica-del-numero-cliente).

La lettura controlla l’ambiente prima di interrogare Twilio. Dopo il recupero remoto si ricontrollano scadenza, telefono atteso e tentativo sotto lock account. I repository contatto e profilo ricevono esplicitamente l’ambiente del runtime per il consumo.

Da services/checkout-api, impostare PIZZAOS_TEST_DATABASE_URL sul PostgreSQL locale pizzaos_individual_test e CHECKOUT_ACCEPTANCE_DATABASE_URL sullo stesso database per includere anche le integrazioni. Eseguire `pnpm exec vitest run --config ../../vitest.config.ts src/phone-verification src/platform-integrations`. La suite di accettazione telefono usa la seconda variabile se presente, altrimenti la prima come in CI. [Evidenze e passi del collaudo P0-2](../../../../.agents/product-definition/flows/platform-integrations.md#prove-e-limiti).

## Credenziali e sede

In test mantenere solo le risorse di collaudo con i nomi già indicati. In produzione i nomi senza prefisso indicano le risorse operative. Per Sandbox configurare separatamente tutte le variabili del canale con prefisso SANDBOX_, incluso SANDBOX_PHONE_VERIFICATION_OTP_SECRET per WhatsApp. Non riutilizzare mittente Meta, servizio Verify, token o segreto operativi. Nessun fallback. Applicare la migrazione prima dell’avvio. sandbox_provider distingue le prove affidate alle credenziali alternative di produzione. La chiave integration_id include la sede per il checkout e rimane globale per il profilo. Le prenotazioni mensili restano per scheda anche cambiando modalità.
