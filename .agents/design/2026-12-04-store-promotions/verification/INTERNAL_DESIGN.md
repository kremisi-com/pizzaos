# Design interno — verification

Adattare i moduli proprietari esistenti senza import fra app. Servizio: repository canonico e selezioni transazionali, snapshot attivazione e validazione rigorosa. Admin: adapter HTTP, lifecycle autosave, operazioni esplicite; preview senza dipendenza runtime client. Client: componenti feature con API iniettata e configuratore esistente. Media: deposito sede e workflow AI persistente esistente.

Checklist: ogni requisito nel REQUIREMENTS.md ha implementazione e test; precondizioni preservate; nessuna duplicazione di autorità prezzi; risposte tardive non cambiano risorsa; documenti e verifiche aggiornati.
