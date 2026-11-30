# Logo della sede e firma PizzaOS

Incremento approvato: logo gestito in Profilo, persistente per sede e usato nel client del locale, incluso accesso. Admin e demo conservano PizzaOS. Footer comune «Powered by PizzaOS», con link sul solo PizzaOS a https://pizzaos.app.

Upload PNG/JPEG/WebP fino a 5 MiB; frontend e backend WebP qualità 80, massimo 512×512, proporzioni e trasparenza conservate, senza ritaglio né ingrandimento. Andrea ha richiesto di ottimizzare tutti i file già nel frontend per ridurre il trasferimento e rispettare il limite predefinito delle richieste Vercel; il backend valida e normalizza comunque. Caricamento separato dall'attivazione tramite configurazione revisionata. Nessun deploy manuale incluso; push soggetto al CI/CD già configurato sul branch.

Un solo incremento verticale con test indipendenti dai dettagli di implementazione: [requisiti](identity/REQUIREMENTS.md), [contratti](identity/CONTRACT_DESIGN.md), [interni](identity/INTERNAL_DESIGN.md).

Esiti e limiti: [verifica locale](verification.md).
