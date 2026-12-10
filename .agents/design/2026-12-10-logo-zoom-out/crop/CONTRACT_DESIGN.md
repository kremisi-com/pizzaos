# Contratto

Il [contratto esistente](../../../../packages/domain/src/store-logo.ts) mantiene `StoreLogoCrop { x, y, zoom }`. Le posizioni normalizzate vanno da 0 (sinistra/alto) a 1 (destra/basso), con centro a 0,5. `zoom` accetta numeri finiti da 0,25 a 5 inclusi. Ad esempio `{x: 0.5, y: 0.5, zoom: 0.25}` è valido, mentre 0,24 o una stringa sono rifiutati. [Firme](contracts.ts.stub)

Il checkout-api verifica il permesso di configurare la sede e la revisione corrente. L'unità atomica è l'aggiornamento della configurazione della sede con il riferimento al logo valido per quella sede. Il campo omesso conserva il valore, null ripristina il default. La sostituzione o rimozione dell'immagine azzera il ritaglio omesso e preserva il colore. Un aggiornamento indipendente del colore riusa la sua precondizione e può salvare senza sovrascrivere il ritaglio.

Il salvataggio riusa il lifecycle del Profilo. Con lo stesso campo modificato da un altro operatore, la bozza resta disponibile e il conflitto impedisce la riscrittura. In caso di esito incerto, la rilettura riconcilia la modifica prima del reinvio. Letture tardive e invalidazioni remote seguono il confronto delle revisioni. Al cambio sede o alla chiusura del form le risposte pendenti appartengono alla sessione originale. Il successo indica conferma e stato coerente.
