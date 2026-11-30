# Contratti pubblici

Nuovo entry pubblico @pizzaos/domain: PushSubscriptionData { endpoint: string; keys: { p256dh: string; auth: string } }; OrderPushConfiguration { enabled: boolean; publicKey: string | null; subscribed: boolean }; OrderPushApi { configuration(storeId: string): Promise<OrderPushConfiguration>; subscribe(storeId: string, subscription: PushSubscriptionData): Promise<void>; unsubscribe(storeId: string, endpoint: string): Promise<void> }. Browser identity never in request.

GET /v1/pilot/push?storeId=...&endpoint=... (endpoint opzionale per riconoscere questo browser, non un altro dispositivo) -> OrderPushConfiguration; POST /v1/pilot/push/subscriptions {storeId,subscription}; POST /v1/pilot/push/unsubscribe {storeId,endpoint}. JSON severo, no-store, errori OrderingError. Configuration richiede account valido e sede esistente/autorizzata dall’origine. Public configuration.subscribed deve riferirsi al solo endpoint passato e alla sessione corrente, mai a un altro dispositivo. Il metodo browser configuration può accettare endpoint opzionale come secondo parametro.

Capability client: OrderPushPrompt { api: OrderPushApi; accountId: string; storeId: string; orderId: string; recovery?: boolean }. recovery=true per pagina Ordini: consente attivazione dall’app iOS installata dopo la submission, senza nuovo prompt automatico per gli altri browser.

Capability server (src/order-push/index.ts): createOrderPushService({repository,configuration,sender,isSessionActive,now?}) -> { configuration(context,storeId,endpoint?), subscribe(context,storeId,subscription), unsubscribe(context,storeId,endpoint), dispatchFor(subscriptionId): Promise<JobOutcome> }. context={actor: IndividualActor|null,origin:string,sessionId:string} è attendibile solo quando ricavato dall’autenticazione server. Configuration = {publicKey:string;privateKey:string;subject:string}|null; sender.send(subscription,payload):Promise<void> restituisce errori con statusCode per classificare 404/410/429/5xx. isSessionActive(sessionId,customerId):Promise<boolean>.

Repository decorator: withOrderPush(repository, now?) -> OrderingRepository. Intercetta mutazione autorevole e aggiunge outbox atomica, tutti i consumatori usano il repository decorato. Estensioni opzionali OrderingState.orderPush di proprietà server: subscriptions e messages, identità opache e deduplica persistente. Planner aggiunge kind push con entityId=subscriptionId; dispatchFor usa lease persistente e restituisce done/wait/blocked. Nessun token/endpoint nel payload job.

Esempi: pending_payment -> awaiting_acceptance non invia ricevuto; awaiting_acceptance -> accepted accoda una push per iscrizione attiva; revisione note non accoda; accepted -> preparing accoda preparazione; failed HTTP410 marca iscrizione inattiva. Senza iscrizione prima della transizione nessun messaggio recuperato dopo. Ordine gruppo inviato usa customerId host del canonico.

Precondizioni: account valido, sessione server non vuota, origine HTTPS o localhost soltanto per fixture client, sede coerente con contesto host HTTP. Endpoint valido, p256dh 65 byte EC non compresso, auth 16 byte base64url. Endpoint già associato a diverso account viene rifiutato se sessione precedente attiva; dopo logout può essere riassociato esplicitamente.

Chiarimento: subscribe del servizio restituisce Promise<{id:string}>, identificativo opaco utilizzabile per dispatchFor. Il port browser resta Promise<void> e ignora il body.

Firme pubbliche dichiarative: [PUBLIC_CONTRACT.d.ts](PUBLIC_CONTRACT.d.ts). `deactivateSession(sessionId)` e il callback Auth.js sono esclusivamente server; non esiste un comando browser che scelga una sessione da revocare.
