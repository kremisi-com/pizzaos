# Verifiche dell’incremento MCP

## Ambiente locale

Il client MCP TypeScript invoca il trasporto HTTP di checkout-api. La suite commerciale usa PostgreSQL e verifica ricerca, indirizzo confermato, palette, email pubblica, permessi, revisione e importazione di ingredienti e bozza. Interrompe una risposta dopo il commit, apre una seconda connessione MCP e recupera la ricevuta originale. Verifica foto originale, ripresa della generazione, formati e impasti, pubblicazione e risposte anonime. La prova locale usa provider e origine cliente di collaudo.

La suite OAuth esercita Auth.js e PostgreSQL con il flusso PKCE, il consenso, il token MCP e la revoca della sessione. Il test del registro legge gli schemi esposti da un client MCP e li confronta con il contratto versionato.

- [Contratto demo](../../../services/checkout-api/src/mcp-commercial-demo.contract.test.ts)
- [Contratto OAuth](../../../services/checkout-api/src/mcp-oauth.contract.test.ts)
- [Contratto del registro](../../../services/checkout-api/src/mcp/registry.contract.test.ts)

## Pilota test

La procedura per annotare release, accesso OAuth reale, risultati e URL cliente è nel [runbook MCP](../../../services/checkout-api/mcp-pilot.md).
