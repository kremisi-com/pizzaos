# Contratti

POST /stores/:id/connect accetta {mode: 'new'|'existing'} e restituisce {url}. Il callback dell'autorizzazione verifica stato, utente e sede. POST /stores/:id/publish accetta {subdomain} e restituisce RestaurantStoreOverview. Solo il super admin pubblica. Il servizio applica i vincoli a ogni nuovo impegno e mantiene la possibilità di riconciliare il precedente sul conto originario.
