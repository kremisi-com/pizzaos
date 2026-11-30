# Disegno interno

Workflow5/Nitro nel servizio, Node steps e orchestrazione use workflow. SQL in jobs/schema.sql applicato da migrate coordinato root. beforeCommit job planner diff/generazioni, dispatchattemptUUID fresco, deadline visibility15s, server transaction_timeout10s e3s admission. Un start dispatcher per txn. Dispatcher legge proprio attempt, sleep mirato fino visibilità; orfano termina, DB error retry. Child start con key/generation, generazioni obsolete no-op. Stripe30s/2m/5m/15m cap15m e webhook wake, deadline anticipa. Email lease/coda/Message-ID/backoff esistente. GET groups non tick. Rimuovere daemon/interval soltanto dopo integrazione. Checklist crashmatrix, ordering SMTP, nessun secret negli step, produzione rawwebhook intatto.

