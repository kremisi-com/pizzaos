# Disegno interno

Proiezioni di valore prima/dopo callback finale repository; UPSERT revision bigint solo quando hash valore cambia e ACL diff atomico. Raw SQL query firmata via @neon/realtime/server, join grants per principal verificato e sessione/capability. SDK browser collaudato dietro ConnectUpdates. Una connessione per app e rinnovi raggruppati. onChange confronta revisioni e raggruppa invalidazioni, niente eventi economici da interpretare client. Query deterministiche senza now(); confini calendario one-shot. Checklist: tutti9consumer, revoca, stale, rollback, guest, nessun secret/log/storage.

