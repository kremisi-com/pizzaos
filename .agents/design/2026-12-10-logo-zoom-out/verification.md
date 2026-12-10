# Verifiche locali

- I 70 test mirati coprono editor, resa cliente e contratto HTTP. Lo zoom al 25% viene persistito, il 24% viene rifiutato, un conflitto conserva la bozza e il ripristino torna al 100%.
- La prova `pnpm exec playwright test --config playwright.store-logo-presentation.config.ts` usa file con proporzioni quadrate, verticali e orizzontali e con trasparenza. Verifica il motivo diagonale nell'editor, il trascinamento, l'annullamento, la rilettura e lo sfondo salvato in Profilo, menu e accesso.
- Controlli locali di lint e tipi per Admin, Client, Domain, UI e Checkout API. Build di Admin, Client e Checkout API. Passano `pnpm architecture:check` e il controllo della [decisione MCP](../../product-definition/mcp-coverage/2026-12-10-logo-zoom-out.json).

La prova browser usa il servizio in memoria. Questa scheda attesta verifiche locali.
