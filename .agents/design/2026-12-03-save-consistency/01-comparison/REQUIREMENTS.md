# Requisiti osservabili

R1. Stessi dati con chiavi oggetto in ordine diverso non sono una modifica concorrente. Esempio ingrediente con id/nome/scorta riordinati: scorta 10 → 12 si salva.
R2. Una variazione reale sullo stesso campo conserva il conflitto: scorta iniziale 10, remota 9, locale 12; nessuna scrittura e bozza 12 conservata.
R3. Campi sede indipendenti aggiornati altrove sono conservati. La revisione inviata è quella della rilettura.
R4. L'ordine degli array significativi resta significativo; la correzione non ordina ingredienti o altre liste.
R5. Salvataggi consecutivi e in coda conservano input, focus e baseline canonica. Il successo compare solo dopo risposta positiva; il conflitto backend non viene ritentato automaticamente.
R6. Nessun cambio a API, giacenze, UI o modalità di ricaricamento. A questo incremento il confronto ingredienti resta sull'intero elenco: la granularità si risolve nel successivo.
