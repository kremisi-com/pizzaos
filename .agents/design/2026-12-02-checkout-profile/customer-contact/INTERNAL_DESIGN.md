# Implementazione

Tabella dedicata customer_ordering_contacts con chiave customer_id, phone; nessun cambiamento allo snapshot ordini in migrazione concorrente. DDL idempotente nella migrazione schema.sql del servizio. Route registrate nel builder e consentite sui domini sede. Hook client condiviso per caricamento contatto, protezione edit e account switch; salvataggio prima del nuovo tentativo checkout.

Checklist: autenticazione, validazione esatta, persistenza per account, fallback storico, edit conservati, errore salvataggio senza ordine, nessuna modifica retry o contatti storici.
