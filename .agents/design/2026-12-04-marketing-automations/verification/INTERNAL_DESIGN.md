# Disegno delle verifiche

Test agent separato riceve soltanto REQUIREMENTS e CONTRACT_DESIGN, con accesso alle fixture pubbliche. Test RED precedono completamento dei metodi; i bug emersi dal riesame ricevono regressioni indipendenti prima della chiusura. Usare PostgreSQL 18 locale e Node 24, parallelismo limitato per evitare timeout da saturazione. Browser admin isolato, provider in memoria; build in directory separata. Controllare confini architetturali e diff finale; separare le modifiche concorrenti non appartenenti al task tramite baseline e staging selettivo.

Checklist: test funzionali e concorrenza, HTTP auth/errori, autosave, browser, typecheck/lint/build, documentazione/link, commit remoto verificato, nessun deploy o invio reale implicito.
