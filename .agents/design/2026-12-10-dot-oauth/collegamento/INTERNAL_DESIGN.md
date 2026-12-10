# Disegno interno

Record OAuth esistenti: binding persistente per grant, campi account/client/sede, limite assoluto, limite inattività, stato e motivo revoca. Token opachi con gli ID già protetti da digest. Le condizioni sono rivalutate anche dall'ingresso MCP, che restringe i permessi alla sede della famiglia. Le scritture OIDC del token endpoint e della revoca sono in transazione; l'adapter blocca la famiglia dopo il lookup di un token e rilegge l'originale. Le risposte di errore ordinarie annullano le scritture; la revoca intenzionale viene salvata anche nel caso invalid_grant. Audit con soli identificatori e motivo, senza materiale segreto. La cancellazione canonica degli account e la rivalidazione delle autorizzazioni impediscono l'uso dei token già emessi.

- [x] Consenso, permessi, isolamento e logout.
- [x] Durate, refresh, replay e revoca concorrente.
- [x] Audit, regressione Codex e procedura di rilascio.
