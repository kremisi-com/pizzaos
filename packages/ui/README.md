# @pizzaos/ui

## Purpose

Owns reusable UI primitives shared across PizzaOS apps.

## Ownership

This package owns:

- reusable cross-app presentational primitives
- API-stable component interfaces for shared use

This package does not own app-specific workflows.

## Public API

Entry point: `@pizzaos/ui`

Current exports from `src/index.tsx`:

- `PrivateInvitation` — conferma esplicita di un invito monouso con token nel frammento, senza persistenza. Il chiamante seleziona endpoint ed eventuale conferma della maggiore età.
- `ShellCard`
- `Button`
- `Input`
- `Dialog`
- `Card`
- `Tabs`
- `Toast`
- `Badge`
- `DataList`
- `Table`
- `StatusIndicator`
- `NetworkState` — stato asincrono accessibile per `loading`, `error`, `session-expired` e
  `temporarily-unavailable`; le callback `onRetry` e `onReauthenticate` restano di competenza dell'app.

## Import Rules

- Must not import from any `apps/*` path.
- May depend on platform libraries and shared package public APIs.
- Consumers must import from `@pizzaos/ui` only, never `@pizzaos/ui/src/*`.

## Logo accessibile

`BrandLogo({ src, decorative?, className?, width?, height? })` rende un asset fornito dal chiamante con nome accessibile `PizzaOS`; `decorative: true` produce alt vuoto. Mantiene proporzioni e dimensione massima del contenitore, senza dipendere da Next.js o da un'app. Gli asset ufficiali sono esposti da `@pizzaos/brand`. Badge e indicatori consumano i token semantici del tema invece di palette locali.

`useImageCrop(src, { x, y, zoom })` offre gli stili per allineare e ridimensionare un'immagine rispetto al cover. Applicare `frameStyle` a un riquadro dimensionato e con overflow nascosto, e `imageStyle` all'immagine. Passare l'immagine a `readImageSize` dal ref e al caricamento. Il chiamante resta proprietario di sfondo, interazioni e persistenza.
