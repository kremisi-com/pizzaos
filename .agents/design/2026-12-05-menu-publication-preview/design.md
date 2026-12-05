# Anteprima menu con extra correnti

Andrea approva il 5 dicembre 2026 una correzione separata prima del deploy dei caricamenti. Il controllo browser fallisce anche sul commit baseline `2f0fe6e3`: l'anteprima promozioni valida per pubblicazione la bozza con la vecchia firma degli extra, prima che l'admin possa mostrare le modifiche correnti.

Owner: `services/checkout-api`, contratto `MenuOperations.previewPublication` e route menu-admin esistenti. L'admin mantiene il confronto extra, Annulla e la conferma esplicita già previsti. Nessun nuovo endpoint, schema, nome o testo UX. Il servizio simula l'anteprima con gli extra correnti, senza salvare né pubblicare. Permessi, revisione menu, bozza esistente, validazione del catalogo/prezzo e revisione promozioni restano necessari. La pubblicazione conserva i propri controlli e transazione.

Requisiti e contratti precedono la correzione. Test indipendenti attraverso i port pubblici; regressione browser `menu-publication-extras.spec.ts` già presente. Gate: contratti pertinenti, backend lint/typecheck/test/build con PostgreSQL 18 locale, architettura e browser; verifica online separata attraverso il rilascio standard.
