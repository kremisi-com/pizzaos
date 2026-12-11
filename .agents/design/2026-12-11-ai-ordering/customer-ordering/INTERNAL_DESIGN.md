# Progettazione

- Registro MCP cliente senza dipendenza dai tool operatore. Schemi di input stretti e validazione gettoni per scrittura. OAuth riusa OIDC, Auth.js, PKCE e CIMD con risorsa, scope e record distinti.
- Checkout API genera il link HTTPS dal sottodominio verificato. La chiave univoca è account più UUID richiesta. Compare JSONB per idempotenza e usa un identificativo casuale assegnato dal servizio. Le letture filtrano account, sede e scadenza nella query.
- Catalogo e prezzo della bozza riusano il servizio ordine; il sito importa il carrello individuale con conferma esplicita e riverifica browser e servizio. L'inserimento della bozza immutabile è atomico. Il preventivo è informativo e la transazione di checkout mantiene le sue precondizioni.
- [x] Consultazione anonima e separazione degli accessi
- [x] Validazione e recupero idempotente della bozza
- [x] Passaggio al sito con account e sede corretti
- [x] Verifica dei due registri, migrazione e collaudo locale
