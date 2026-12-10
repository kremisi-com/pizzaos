# Contratto pubblico

```ts
/** Valida il bearer per la chiamata corrente e restituisce l'identità autorevole. */
verify(token: string): Promise<(IndividualActor & { mcpStoreId?: string }) | null>;
```

- Consenso POST /oauth/mcp/interaction/:uid con origine Admin, cookie Auth.js, decision=allow e storeId (ChatGPT). I redirect OAuth usano le semantiche correnti. Mancanza di permesso restituisce access_denied. Nel GET di consenso il nome del campo è storeId. Codex non richiede storeId.
- POST /oauth/mcp/token usa il form standard. Il refresh accetta client_id e refresh_token, con grant_type=refresh_token; resource e scope possono essere omessi e, quando presenti, devono mantenere il perimetro originale. Riuso, revoca, inattività e limite assoluto restituiscono invalid_grant. Una risposta riuscita ha access_token, refresh_token, scope, token_type ed expires_in.
- GET /oauth/mcp/connections mostra i collegamenti ChatGPT dell'account Admin autenticato. POST allo stesso indirizzo richiede origine Admin e campo grantId di un collegamento proprio. Il completamento torna alla lista con 303. Ripetere il distacco è idempotente. Il valore grantId identifica una famiglia e non autorizza chiamate o revoche di altri account.
- POST /oauth/mcp/revoke accetta il form OAuth con client_id e token. Token sconosciuti o estranei non alterano lo stato; un token ChatGPT riconosciuto del client revoca la relativa famiglia. MCP rifiuta con 401 un bearer revocato, scaduto o privo di accesso sulla sede. Un tool con sede diversa rifiuta l'operazione senza leggerne i dati.
- L'unità atomica è la famiglia. Avanzamento della finestra, consumo e nuovi token appartengono allo stesso commit prima della risposta. Una revoca concorrente ha precedenza su qualsiasi uso successivo al suo commit. Una chiamata MCP già autorizzata può completarsi con le verifiche di permesso proprie del servizio.
