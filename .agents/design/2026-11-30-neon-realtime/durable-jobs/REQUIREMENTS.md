# Requisiti osservabili

Ogni mutazione che richiede esecuzione futura viene salvata solo se il dispatcher è ammesso. Non disponibile entro3s: rollback e503, retry stessa chiave sicuro. Il lavoro prosegue a browser chiusi, senza scansioni globali periodiche. Un job scaduto/superato non applica effetti. Retry di pagamento/rimborso non duplica effetti; email ordinate per ordine/destinatario. Errori incerti gruppo producono diagnostica sanitizzata. Le GET non avviano riconciliazione Stripe. Workflow contiene solo ID opachi, non clientSecret/contatti/token.

