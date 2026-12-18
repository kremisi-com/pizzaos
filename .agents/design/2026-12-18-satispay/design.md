# Satispay tramite Stripe Connect

## Requisiti critici
La Pizza Speciale, ordini individuali e quote anticipate. Solo per conto con capability attiva e importo EUR 50–99999999 centesimi. Carta e contanti invariati anche in assenza del wallet. Esclusi saldo, modifiche, mance, abbonamenti e PayPal. Nessuna attivazione automatica.

## Contratto e accettazione
checkout-api conserva il canale online storico card e distingue wallet opzionale satispay. Omissione mantiene il comportamento precedente, null e combinazioni con contanti non valide. La transazione di prenotazione lega attore autenticato, sede, conto, importo autorevole e scelta alla chiave esistente. Una quota richiede appartenenza e revisione corrente. Cambio scelta con stessa chiave in conflitto. Nessun fallback sulla piattaforma. Se il metodo viene revocato Stripe deve rifiutare la creazione, mai sostituire la carta.

Ritorno duplicato, assente o falsificato non prova l’incasso. Rileggere lo stesso tentativo prima di riprovare, anche dopo risposta persa. Ignorare risposte fuori contesto, preservare bozze e non salvare segreti. Webhook e riconciliazione devono convergere sul conto originale. Annullamento concorrente con successo richiede rilettura. Rimborso anche parziale in attesa fino a conferma o fallimento.

## Disegno interno
Leggere capability fuori transazione. PaymentIntent esclusivo per il metodo scelto con Stripe-Account, conferma Stripe.js e ritorno alla pagina di origine. Riutilizzare riconciliazione e rimborsi esistenti. Separare test locali, sandbox e abilitazione live.
