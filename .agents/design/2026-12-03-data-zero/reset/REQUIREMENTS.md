# Requisiti

- Solo environment test e database pizzaos_test oppure pizzaos_individual_test. Solo storage entities già attivo, nessun job pending/running. Altrimenti errore senza modifiche.
- Input: sede da conservare, email superadmin configurate, apply, expectedFingerprint per apply. Sede assente o superadmin non specificati: errore senza modifiche.
- Anteprima read-only: conteggi per tabella prima/dopo previsti e impronta dell'intero dato applicativo rilevante. Non restituisce dati personali.
- Apply con impronta assente o obsoleta fallisce atomicamente. Le scritture concorrenti vengono escluse nella transazione; nessuna modifica parziale in caso di errore.
- Conservare esattamente sede scelta con ingredienti/prodotti, bozze, calendario protetto della sede, configurazione promozionale (programmi/coupon) e rider della sede. Conservare membership di quella sede e identità Auth.js/account OAuth di operatori, rider e superadmin, confrontando email case-insensitive. Anche staff senza account deve poter accedere nuovamente mediante grant conservati.
- Eliminare altre sedi e immagini; conservare tutti i byte delle immagini appartenenti alla sede mantenuta.
- Eliminare identità solo clienti, tutti contatti/sessioni/token, ordini/gruppi/pagamenti/rimborsi/idempotenza/prenotazioni/punti/preferenze/statistiche/email/push/eventi e relativi indici/code/risorse. Le identità staff non conservano dati cliente.
- Vecchio snapshot e manifest non devono contenere storico eliminato. Storage finale entities, non sospeso, rollback precedente chiuso; schema e permessi invariati.
- Proiezioni e grant realtime riflettono i soli dati rimasti; i contatori superstiti non arretrano. Catalogo e accessi staff restano utilizzabili.
- Nessuna chiamata a provider, nessun backup, nessuna nuova registrazione cliente/ordine durante verifica.
