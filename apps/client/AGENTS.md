# Client Agent Guidelines

## Product role

`client` owns the customer ordering experience.

## UX priorities

Design mobile-first and prioritize fast reorder, clear availability, transparent pricing, allergens, delivery and pickup slots, guided pizza customization, and low-friction checkout.

Use the warm-tech-premium expression of the shared PizzaOS brand: approachable and food-oriented, with precise interactions and clear feedback.

## Local constraints

- Product-facing UI and copy remain Italian.
- Features consume the public port for their experience through app composition: `ClientApiContract` for the demo and the persistent individual/group/promotions ports for operational flows. Features never depend on a concrete repository.
- `localStorage` is limited to explicitly browser-owned state: the operational individual draft, non-secret recovery markers approved by the ordering flow, the temporary rider simulation preference, and isolated demo state. It must not replace authoritative orders, groups, permissions or payments, and must not contain card data, capabilities, credentials or payment client secrets.
- Order timeline, availability, slot conflicts, and payment state must follow their owning contract; do not invent a second source of truth inside a feature.
- Keep client code independent from `landing`, `admin`, and service implementation files.

## Required verification

Run the client lint, typecheck, test, and build commands from [`client/README.md`](README.md), plus `pnpm architecture:check` for boundary changes and the relevant Playwright flow for ordering changes.
