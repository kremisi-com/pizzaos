# WhatsApp Meta e alternativa SMS

Decisione approvata: account e costi PizzaOS; WhatsApp tramite Meta Cloud API, SMS tramite Twilio Verify. Due integrazioni superadmin indipendenti («Meta WhatsApp», «Twilio SMS»). Nessun invio automatico alternativo; il cliente apre SMS e conferma l'invio dopo il cooldown condiviso di 60 secondi.

Owner autorevole: checkout-api. Il client presenta il flusso e restituisce la prova al form; soltanto la transazione contatto/profilo consuma la prova. Esistenti legacy conservati. Configurazioni, credenziali e collaudi reali rinviati. Su richiesta dell'utente le nuove suite sono rinviate, in deroga al TDD della skill SDD; eseguire le verifiche esistenti senza presentarle come copertura dei nuovi scenari.

Una sola attività completa comprende contratto, persistenza, provider, runtime, pannello e widget. Nessun nuovo tool MCP: configurazione nel pannello superadmin, verifica nel flusso cliente autenticato.
