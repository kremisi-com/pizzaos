# Landing story

Original design variants, demo handoff, policies and acquisition analytics used by [showcase](../showcase/README.md). The previous LandingShell and /api/demo-request remain available for the original design tests. The public home now uses the free demo and separate contact flows. See [the POC flow](../../../../../.agents/product-definition/flows/poc-and-interface.md).

Run `pnpm --filter @pizzaos/landing test` for its page and form coverage.


`acquisition-analytics.ts` possiede gli eventi marketing del modulo demo: `demo_form_open` e `generate_lead`, con intento e UTM validati dall'URL corrente. Il successo segue la conferma dell'API, con guardia contro doppio invio. Non invia campi personali del form e non modifica i consensi. Bootstrap Google e limiti dei report sono descritti nel [README landing](../../../README.md#attribuzione-del-traffico-dalle-sedi). [Test del percorso](../../../../../tests/landing-acquisition.test.tsx).
