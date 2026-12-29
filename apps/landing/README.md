# @pizzaos/landing

Su pilot.pizzaos.app il server seleziona gli ingressi Pilot per demo,
registrazione e anteprima. Le richieste al CMS usano l'autorità canonica
del pilota. [Ingressi](../../.agents/product-definition/architecture/pilot-deployment.md#ingressi-permanenti-del-pilota-tecnico).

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
- `KREMISI_MAIL_ENDPOINT` is read by checkout-api for lead notifications. The landing sends form data to the site service.
- `LINK_CLIENT`: optional HTTPS demo client origin. The manual access path is `/poc`. Default: `https://client.pizzaos.app/poc`.
- `LINK_ADMIN`: optional HTTPS demo admin origin. The manual access path is `/poc`. Default: `https://admin.pizzaos.app/poc`.
- `PIZZAOS_DEMO_HANDOFF_SECRET`: optional server-only key of at least 32 characters shared with checkout-api, separate from its manual demo password. After the service saves a valid demo lead, this key signs a short-lived pass for each destination.
- `NEXT_PUBLIC_SITE_URL`: optional canonical public URL used for SEO metadata, social sharing, sitemap, and robots. Defaults to `https://www.pizzaos.app`.
- `NEXT_PUBLIC_CLARITY_PROJECT_ID`: optional Microsoft Clarity project ID. When unset, the Clarity tracking script is not rendered.
- Google tag measurement ID is currently configured as `G-6SN8XE5KY1` in `app/google-tag.tsx`.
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
