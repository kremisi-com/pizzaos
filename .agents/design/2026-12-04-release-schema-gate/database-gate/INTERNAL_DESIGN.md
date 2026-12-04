# Implementazione

Estrarre lo schema corrente dal comando migrate in un modulo server-only. Riutilizzare SQL e configurazione del ruolo storage esistenti. Lock advisory transazionale per database/schema prima del DDL; lock_timeout e statement_timeout locali. Catalogo esplicito dei requisiti di relazione/colonna/tipo, PK e indici; test locale della copertura del catalogo rispetto allo schema installato. Verifica pg_catalog e funzioni has_*_privilege, senza letture applicative.

Verificare nello stesso commit owner prima del COMMIT; verifica ulteriore con il pool runtime dopo il commit prima di autorizzare il rilascio. Il comando separato di verifica non muta lo schema. I wrapper CLI stampano soltanto esiti e codici sicuri. Nessun pool globale, nessuna migrazione all'avvio HTTP.
