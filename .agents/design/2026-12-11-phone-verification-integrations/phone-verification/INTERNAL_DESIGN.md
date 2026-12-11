# Interni

Tabelle challenge e riserve invio persistenti. Twilio REST con fetch e timeout; Basic auth, service SID, lingua it; nessun messaggio/codice nei log. Lock quota globale/account/numero/IP transazionale prima del provider; riserve conservative includono fee successo, no rimborso automatico su incertezza. Stato challenge dopo provider con aggiornamento condizionato per non sovrascrivere approvazione tardiva. Invio requestId per account unico. Conferma provider fuori lock, poi approvazione atomica con baseline originale; finalizzazione prova nella transazione contatto/profilo. Job/schema e grant aggiornati nella migrazione e contratto schema.

Checklist: legacy una sola volta; account lock condiviso; storico immutato; validazione server canali; budget/limiti; idempotenza incerta; consumo prova atomico; retry idempotente; nessun codice persistito; guard checkout senza bloccare recuperi.
