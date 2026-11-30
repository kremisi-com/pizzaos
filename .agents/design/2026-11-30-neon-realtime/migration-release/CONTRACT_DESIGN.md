# Contratto pubblico

Comando bonifica con --apply opzionale, default analisi; output strutturato senza PII/credenziali. PGdump/restore18 con connessione diretta tramite env, mai argv/log. Test DB richiedono PIZZAOS_TEST_DATABASE_URL con database pizzaos_individual_test. Migrazione applica schema snapshot, realtime e jobs idempotentemente. Config NEON_REALTIME_SECRET server-only e NEON_REALTIME_URL pubblico in envelope autorizzato. Ambiente test richiede Stripe sandbox. Progetto nuovo nome pizzaos, branch test/production e database già esistenti mantenuti; nessun suffisso visibile inventato.

