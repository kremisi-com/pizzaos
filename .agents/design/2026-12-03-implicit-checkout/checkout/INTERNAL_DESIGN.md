# Implementazione interna

Debounce del preventivo quando checkout autenticato e draft completo, con cancellazione logica delle richieste obsolete tramite generazioni. Separare aggiornamento riepilogo da busy economico. Conservare Elements durante invalidazione quote e pagamento. Confrontare snapshot economico e scelte canoniche al clic; nuovo fingerprint usato direttamente senza attendere setState. Lock sincrono del submit, rilasciato su ogni percorso. Preservare retry idempotente già presente.

Checklist: guest solo accesso; auto quote; stale responses; confronto al clic; conflitti; Elements; recupero; test individuale/gruppo; documentazione.
