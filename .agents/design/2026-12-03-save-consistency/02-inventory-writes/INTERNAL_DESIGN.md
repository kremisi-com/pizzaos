# Implementazione proposta

Prima completare l'inventario dei writer e la revisione del contratto wire (inclusi creazione, Profilo e frontend aperti); questi sono prerequisiti dei test indipendenti, non dettagli da improvvisare durante il codice.

Estendere il port pubblico domain; implementare comandi nel servizio usando persistence ed entity-ordering-storage esistenti. Pianificare e acquisire le risorse coinvolte con lo stesso ordine dei writer di checkout, gruppi, menu e rimozione. Rileggere sotto transazione, verificare valori attesi sui campi scritti, validare l'intero risultato e riserve, persistere solo differenze e invalidazioni atomiche. Non creare un secondo writer indipendente o un repository alternativo.

Il batch restituisce la sede canonica operatore; l’admin riallinea la baseline per campo e ingrediente e conserva le modifiche accodate. L'ordine batch lavora sulle sole posizioni. Confronti canonici come nella fase 01, senza ordinare array semanticamente ordinati. Nessun invio read-before-write ordinario dal browser per modificare una scorta.

Proteggere il vecchio endpoint completo: richieste precedenti alla migrazione devono essere rifiutate in modo sicuro quando includono una modifica obsoleta al Magazzino. Il nuovo writer Profilo preserva ingredienti e usa le garanzie attuali per gli altri campi; non allentare la revisione globale del vecchio writer. Verificare che un aggiornamento Profilo possa ancora confliggere prudentemente con un consumo: la granularità completa del Profilo è fuori da questo incremento.

Prove: contratti servizio, concorrenza PostgreSQL reale, integrazione HTTP, scorte/riserve individuali e gruppo, rimozione e pubblicazione simultanee, due browser con rete ritardata. Misurare conteggio richieste: il salvataggio Magazzino non richiede una lettura preventiva dell'intera sede. Nessuna soglia arbitraria di latenza prima del baseline online.

Checklist: [ ] R1 ingredienti indipendenti; [ ] R2 campi indipendenti; [ ] R3 conflitti; [ ] R4 null/zero; [ ] R5 riserve/ruoli; [ ] R6 unità e batch; [ ] R7 tutti i writer; [ ] R8 menu/realtime; [ ] R9 errori/esiti incerti.
