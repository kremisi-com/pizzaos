# Disegno interno

L’adapter MCP risolve identità di prova configurate nel processo. Il writer ricava la chiave privata del checkout da identità operatore, sede e UUID tramite HMAC con il segreto stabile del runtime. L’ordine si recupera dal registro canonico di idempotenza e si rilegge tramite lo storico cliente. La transizione usa revisione ordine e assegnazione attesa nello stesso commit. Il rider deve essere ancora assegnato e attivo nel commit di completamento. Il comando di abilitazione conferma lo stato attivo in un unico commit del modulo Consegne.

Il contatto test e l’identità restano sul server. L’adapter Stripe legge intento, conto, ambiente, totale e collegamento all’ordine prima della conferma. La chiamata al provider usa una chiave fissa per intento. La riconciliazione canonica gestisce le risposte interrotte dopo il possibile commit.

- [x] Preventivo, prenotazione, pagamento e completamento riusano le operazioni canoniche.
- [x] Transizioni legate alla prova specifica, con permessi controllati nel writer.
- [x] La risposta MCP proietta le evidenze senza segreti o contatti.
