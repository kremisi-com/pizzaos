# Disegno interno

Usare il supporto CIMD di oidc-provider. Limitare sia il recupero del documento sia l’accettazione del client all’URL ufficiale esatto e imporre il solo callback stabile. Riutilizzare la risoluzione della sessione, il grant per client e il controllo del token esistenti. Usare nomi client locali nella pagina di consenso. Il rilascio coordinato verifica il servizio senza nuovi schemi. La sola pagina del consenso usa `Referrer-Policy: same-origin` affinché l’invio nativo del form conservi l’header `Origin` richiesto da proxy e servizio. Le altre risposte OAuth usano `no-referrer`. La CSP del consenso ChatGPT include il solo callback preregistrato in `form-action` per consentire il redirect dopo il POST in Chromium.

- [x] Discovery, allowlist CIMD, consenso e verifica del token per entrambi i client.
- [x] Verifica locale con autorizzazione, scambio, refresh e callback rifiutato.
- [ ] Verifica online della connessione e del flusso Dot con arresto prima della pubblicazione.
