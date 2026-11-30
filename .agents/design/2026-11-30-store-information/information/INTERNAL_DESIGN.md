# Implementazione

- Contratto opzionale nello snapshot JSONB esistente, validazione stretta dei campi. Proiezione orari dal calendario in visibleStore per tutti i lettori; rimozione del campo derivato in scrittura, conservazione del publicInformation omesso.
- Fieldset admin nello stesso form e coda autosalvataggio.
- Cover: gruppo azioni assoluto a destra con link informazioni e profilo; logo mantiene dimensioni e comportamento.
- Feature client pura per dettaglio e CSS Module; shell sceglie ID esplicito o prima sede, carica catalogo con gestione errori/retry e annullamento degli aggiornamenti su unmount.
- URL pubblici verificati anche in presentazione; mappa iframe lazy con titolo; allergeni details/summary. Spazi, focus e responsive coerenti con il client.

Checklist: guest e account, gruppo e individuale; nessun dato inventato; pagina diretta e ID mancante; omesso/vuoto; protezione scrittura/revisione; URL sicuri; giorni chiusi; nessuna capacità pubblica; nessun cambiamento checkout; lint/typecheck/test/build e controllo architettura.
