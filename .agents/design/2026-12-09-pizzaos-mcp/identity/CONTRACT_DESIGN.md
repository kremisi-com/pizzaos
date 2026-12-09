# Contratto identità

Il client pubblico pizzaos-codex scopre endpoint e risorsa con i documenti OAuth standard e usa authorization code con PKCE S256. La risorsa è https://api.pizzaos.app/mcp. I token sono destinati a quella risorsa e risolvono un IndividualActor verificato per ogni chiamata. Il browser usa la sessione Auth.js attraverso Admin. Token mancanti o invalidi ricevono 401 e indicazione di discovery. L'ambiente di produzione PizzaOS non espone il server.
