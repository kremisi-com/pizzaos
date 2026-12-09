# Disegno interno

Usare il supporto CIMD di oidc-provider. Limitare sia il recupero del documento sia l’accettazione del client all’URL ufficiale esatto e imporre il solo callback stabile. Riutilizzare la risoluzione della sessione, il grant per client e il controllo del token esistenti. Usare nomi client locali nella pagina di consenso. Il rilascio coordinato verifica il servizio senza nuovi schemi.

- [x] Discovery, allowlist CIMD, consenso e verifica del token per entrambi i client.
- [x] Verifica locale con autorizzazione, scambio, refresh e callback rifiutato.
- [ ] Verifica online della connessione e del flusso Dot con arresto prima della pubblicazione.
