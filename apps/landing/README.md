# @pizzaos/landing

## Produzione pubblica

Il profilo pubblico richiede `PIZZAOS_RELEASE_TARGET=production`, `PIZZAOS_ENVIRONMENT=production`,
`PIZZAOS_PRODUCTION_MODE=public`, `PIZZAOS_SERVICE_URL=https://api.pizzaos.app`, senza ricevitore privato
o modalità Sandbox. Fornire lo stesso profilo durante build e avvio. Su un host pubblico valido,
`GET /api/deploy-probe` restituisce solo target, modalità, superficie e revisione Git completa
da `PIZZAOS_RELEASE_SHA`. Le proprietà di misurazione del Pilot sono escluse.
Per gli esperimenti editoriali la Produzione legge e scrive solo il cookie
`__Host-pizzaos-production-variant`, senza riutilizzare o cancellare quello del Pilot.

Su `www.pizzaos.app` il CMS usa `PIZZAOS_SITE_PROXY_SECRET` dedicato di almeno 32 caratteri,
con origine Admin. La registrazione punta ad Admin di Produzione. Il modulo POC e i contatti
della FAQ salvano i dati con lo stesso identificativo della richiesta solo sul servizio pubblico.
Solo alla conferma del salvataggio di un contatto POC, la landing genera due pass Ed25519
con `PIZZAOS_POC_PRIVATE_KEY` (PEM PKCS8 in base64), distinta da qualsiasi segreto del Pilot.
La chiave privata appartiene esclusivamente alla landing pubblica. Il Pilot usa solo la corrispondente
`PIZZAOS_POC_PUBLIC_KEY` (PEM SPKI in base64). Il browser invia solo il pass via POST,
senza dati del contatto, all’ingresso dedicato richiesto. Il pass scade dopo dieci minuti.
Il modulo della FAQ non rilascia pass. Lasciare vuoti LINK_ADMIN e LINK_CLIENT oppure impostarli su
`https://admin.pilot.pizzaos.app/poc` e `https://client.pilot.pizzaos.app/poc`.
Non configurare la chiave pubblicabile Stripe sulla landing.

Il Pilot con `PIZZAOS_PILOT_ALIASES=dedicated` usa solo `pilot.pizzaos.app`, con target pilot,
ambiente test, API dedicata e link /poc sui propri domini Admin e Client.

## Sandbox operativa

Con target sandbox, ambiente test, PIZZAOS_SANDBOX_MODE=operational e
PIZZAOS_SERVICE_URL=https://api.sandbox.pizzaos.app la home su
sandbox.pizzaos.app indica come usare gli inviti e offre i tre ingressi
alle sessioni esistenti. Il modulo e l’invio demo sono disabilitati.

## Pilot

Su pilot.pizzaos.app il server seleziona gli ingressi Pilot per demo,
registrazione e anteprima. Le richieste al CMS usano l'autorità canonica
del pilota. [Ingressi](../../.agents/product-definition/architecture/pilot-deployment.md#ingressi-permanenti-del-pilota-tecnico).

## Sandbox per le demo simulate

Il profilo `PIZZAOS_RELEASE_TARGET=sandbox`, `PIZZAOS_ENVIRONMENT=test`,
`PIZZAOS_SANDBOX_MODE=demo` espone su `sandbox.pizzaos.app` il modulo
di accesso demo con le policy esistenti. Servono in build e a runtime
`PIZZAOS_SERVICE_URL=https://api.sandbox.pizzaos.app`,
`LINK_CLIENT=https://client.sandbox.pizzaos.app/poc` e
`LINK_ADMIN=https://admin.sandbox.pizzaos.app/poc`. Solo a runtime
impostare due segreti distinti di almeno 32 caratteri,
`PIZZAOS_SITE_PROXY_SECRET` per il salvataggio e
`PIZZAOS_DEMO_HANDOFF_SECRET` per la firma dei pass. Nessun fallback
alle origini o credenziali Pilot. Un host diverso o una configurazione
non verificata impedisce l'accesso.

Il modulo invia i dati e il consenso a `/api/demo-request`. La landing
valida la richiesta della propria origine e trasmette solo il lead demo
all'API Sandbox. Solo una conferma positiva rende disponibili le due demo
tramite POST con pass temporanei distinti per origine. Un esito incerto
mantiene la bozza e ripete lo stesso identificativo e i medesimi dati
alla riprova. Nessun pass manuale, registrazione, CMS, evento marketing
o invio email dalla landing. Test in `src/test/sandbox-landing.test.ts`.

## Purpose

Landing app for PizzaOS product storytelling and primary demo entry.

## Ownership

This app owns:

- route structure under `app/`
- landing-specific page composition
- landing feature modules under `src/features`

This app does not own shared tokens, domain contracts, or reusable cross-app primitives.

## Feature Map

- `app/layout.tsx`: root metadata and layout shell
- `app/google-tag.tsx`: Google tag bootstrap for the landing marketing surface
- `app/seo.ts`: canonical SEO metadata, social sharing image contract, JSON-LD structured data, viewport settings, manifest, sitemap, and robots contracts
- `app/manifest.ts`, `app/robots.ts`, `app/sitemap.ts`: App Router metadata routes for discoverability
- `app/page.tsx`: public home with the published sections and experiment assignments
- [`src/features/showcase`](src/features/showcase/README.md): public site, interactive catalog `/funzionalita`, analytics, leads and Super Admin preview
- [`src/features/home`](src/features/home/README.md): original landing sections, demo handoff and analytics helpers
- `public/brand`: real PizzaOS brand assets sourced from `external/PIZZAOS-ELEMNTS`, including horizontal logos, pictogram, app icon, and the circular pattern used by the landing visual system
- `public/favicon`: legacy PNG favicon fallbacks retained for compatibility
- `public/social`: Open Graph and WhatsApp-friendly social sharing artwork

## Shared Dependencies

- `@pizzaos/brand`
- `@pizzaos/mock-data`
- `@pizzaos/ui`

## Commands

From repository root:

- `pnpm --filter @pizzaos/landing dev`
- `pnpm --filter @pizzaos/landing build`
- `pnpm --filter @pizzaos/landing lint`
- `pnpm --filter @pizzaos/landing typecheck`
- `pnpm --filter @pizzaos/landing test`

## Environment

- `PIZZAOS_SERVICE_URL`: optional API origin. Defaults to `https://api.pizzaos.app` only in Vercel production. Without a local API the public site uses the default content. Server-side access to the site service derives a dedicated credential from `PIZZAOS_DEMO_HANDOFF_SECRET`.
- Public Production uses the checkout-api SMTP transport for lead notifications. `KREMISI_MAIL_ENDPOINT` belongs to the pilot path. The landing sends form data to the site service.
- `LINK_CLIENT`: optional HTTPS demo client origin. The manual access path is `/poc`. Default: `https://client.pizzaos.app/poc`.
- `LINK_ADMIN`: optional HTTPS demo admin origin. The manual access path is `/poc`. Default: `https://admin.pizzaos.app/poc`.
- `PIZZAOS_DEMO_HANDOFF_SECRET`: optional server-only key of at least 32 characters shared with checkout-api, separate from its manual demo password. After the service saves a valid demo lead, this key signs a short-lived pass for each destination.
- `NEXT_PUBLIC_SITE_URL`: optional canonical public URL used for SEO metadata, social sharing, sitemap, and robots. Defaults to `https://www.pizzaos.app`.
- `NEXT_PUBLIC_CLARITY_PROJECT_ID`: optional Microsoft Clarity project ID. When unset, the Clarity tracking script is not rendered.
- Google tag measurement ID is currently configured as `G-6SN8XE5KY1` in `app/google-tag.tsx`.
- The footer links to `/privacy`. It opens the existing Iubenda widget once after loading. If the widget is unavailable or late, visitors can still follow the original policy link. The route is reserved in the CMS and unavailable on Sandbox.
- Iubenda policy embeds are loaded outside preview by `src/features/showcase/route.tsx` using the policy URLs and script sources in `src/features/home/policy-links.ts`. The demo request form requires explicit Privacy Policy and Cookie Policy consent before submission.

## Vercel

- Create a dedicated Vercel project for this app.
- Set `Root Directory` to `apps/landing`.
- Keep install and build aligned with the app-level `vercel.json`.


## Attribuzione del traffico dalle sedi

I link del footer client arrivano direttamente all'origine canonica con UTM: hostname pubblico della sede come sorgente, `referral` come mezzo, `powered_by` come campagna e `client_footer` come posizione. `client` e `client_demo` distinguono ingressi generici e demo. La visita usa il `page_view` già fornito dal Google tag; non viene duplicata.

Il modulo di dimostrazione personalizzata emette `demo_form_open` all'apertura del modulo e `generate_lead` solo dopo risposta API riuscita, con `request_intent` (`demo-access`) e gli UTM presenti nell'URL corrente. La pagina singola mantiene la query durante apertura e invio del modulo; un cookie di sessione dedicato alla variante A/B mantiene la grafica nella stessa visita. Gli eventi sono destinati alla proprietà landing `G-6SN8XE5KY1`, non contengono i campi del lead e non concedono consenso. Gli eventi precedenti al bootstrap sono accodati in memoria e riprodotti dopo la configurazione del tag. Errori di Analytics non bloccano il modulo; invii invalidi, falliti o doppi non generano conversioni.

In GA4 il report Acquisizione traffico mostra sorgente/mezzo/campagna delle visite raccolte. Per un funnel usare `page_view` → `demo_form_open` → `generate_lead`, filtrando per pagina landing e `request_intent`. `generate_lead` deve essere contrassegnato come evento chiave dal pannello GA4 se non lo è già; per usare UTM e intento come dimensioni personalizzate degli eventi registrarli nel pannello. Le modifiche al pannello GA4 non sono incluse nella verifica locale. Il consenso dipende dalla configurazione Google/Iubenda esistente: accettare le policy nel form non viene interpretato come consenso Analytics. Script bloccati, rifiuto del consenso e visite con query rimossa limitano la misurazione; i contatti ricevuti nel super admin restano indipendenti da Analytics.

Verifica: `pnpm exec vitest run tests/landing-acquisition.test.tsx apps/client/src/test/powered-by.test.tsx`, oltre ai controlli delle due app. I test coprono provenienza, bootstrap ritardato, apertura, errori, invio riuscito e deduplicazione; non attestano la ricezione dei dati nella proprietà GA4 online.
