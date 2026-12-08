# Contratti

GET /platform restituisce le fatture per pizzeria e i tre indicatori esistenti; ogni fattura espone issuedAt (ISO UTC o null). Le bozze e lo storico non recuperato hanno null. Il filtro dei KPI conserva le regole attuali.

RestaurantStoreOverview espone publication opzionale, presente sulle letture superadmin, con status pilot, published, ready o blocked e blockers in ordine stabile: first_payment, store_not_provisioned, billing, stripe, address, menu, ordering_domain. Solo blocked ha blocchi. Per una registrazione senza sede indicare il primo pagamento o la creazione della sede, più il dominio se applicabile. Una sede con canone ending ma ancora idoneo può pubblicare.

POST publish e renewal conservano input e risposte. Publish richiede superadmin e assegna sottodominio e publishedAt nella stessa transazione con precondizioni correnti. Renewal richiede superadmin e un valore expected coincidente con Stripe. Il recupero di issuedAt aggiorna soltanto il campo assente per l'ID fattura e registrazione verificati.

URL: /piattaforma, /piattaforma/pizzerie?pizzeria=<registrationId oppure storeId>, /piattaforma/canoni. Il dettaglio usa la chiave stabile della registrazione oppure della sede pilota.
