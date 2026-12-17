# Landing story

Original design variants, demo handoff, policies and acquisition analytics used by [showcase](../showcase/README.md). The public home uses the original demo and contact forms through /api/demo-request. Access is granted only after the site service confirms lead storage. See [the POC flow](../../../../../.agents/product-definition/flows/poc-and-interface.md).

Run `pnpm --filter @pizzaos/landing test` for its page and form coverage.


`acquisition-analytics.ts` possiede gli eventi marketing del modulo demo: `demo_form_open` e `generate_lead`, con intento e UTM validati dall'URL corrente. Il successo segue la conferma dell'API, con guardia contro doppio invio. Non invia campi personali del form e non modifica i consensi. Bootstrap Google e limiti dei report sono descritti nel [README landing](../../../README.md#attribuzione-del-traffico-dalle-sedi). [Test del percorso](../../../../../tests/landing-acquisition.test.tsx).
