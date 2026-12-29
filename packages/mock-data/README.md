# @pizzaos/mock-data

Nella demo Sandbox `browserDemoStorage` separa la simulazione per scheda
e sessione verificata. Mantiene lo stato tra pagine nella stessa sessione,
elimina i dati della simulazione precedente all'ingresso successivo e
ignora eventuali salvataggi tardivi. Il browser riceve solo un identificatore
opaco, inutilizzabile per l'accesso. Nessun ripiego sullo storage permanente.

## Purpose

Owns deterministic seed factories and mock simulation utilities.

## Ownership

This package owns:

- seed factories for app demo starting states
- shared mock helpers used by app surfaces
- deterministic reset and reseed persistence helpers
- deterministic order simulation stepping helpers, including queued future admin orders

This package does not own rendering or app route composition.

## Public API

Entry point: `@pizzaos/mock-data`

Current exports from `src/index.ts`:

- seed factories:
  - `createLandingSeed()`
  - `createClientSeed()`
  - `createAdminSeed(storeId?)`
- client seed browse state includes deterministic `slots` plus visible sold-out and preparation-mode products
- client and admin seeds include resettable local identity sessions; the client has one default delivery address and the
  admin operator is restricted to its seeded authorized stores
- storage and recovery helpers:
  - `getDemoStateStorageKey(appId)`
  - `loadDemoState(appId, options?)`
  - `recoverPersistedDemoState(appId, persistedState, options?)`
  - `reseedDemoState(appId, options?)`
  - `resetDemoState(appId, options?)`
- deterministic simulation:
  - `advanceOrderSimulation(state, now)` advances statuses and moves due `futureOrders` into active `orders`
- constants:
  - `ADMIN_STORE_IDS`
  - `SUPPORTED_ORDER_STATUSES`
- ingredient catalog helpers:
  - `INGREDIENT_CATALOG`
  - `createIngredientFromName(name)`
  - `createIngredientsFromNames(names)`

## Import Rules

- May import shared domain contracts from `@pizzaos/domain`.
- Must not import from `apps/*`.
- Consumers must import from `@pizzaos/mock-data` only.
