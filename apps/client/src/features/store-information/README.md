# Informazioni del locale

Presentazione dei dati pubblici di una sede tramite `StoreInformationScreen({ store })`. La composizione possiede selezione, lettura API, caricamento e retry. La feature mostra identità, contatti, mappa, orari settimanali senza capacità, allergeni espandibili e descrizioni facoltative. Nessun valore commerciale viene inventato. URL solo http/https senza credenziali; nessun HTML interpretato.

Il logo usa lo stesso file, sfondo e ritaglio del menu, riempiendo un riquadro nelle proporzioni 184:63 anche su mobile. Assenza o errore mantengono il fallback PizzaOS completo.

La configurazione appartiene al servizio checkout e si modifica dal Profilo admin. La visita non scrive nel carrello. Test: `src/test/store-information.test.tsx`; [flusso proprietario](../../../../../.agents/product-definition/flows/store-configuration.md#informazioni-pubbliche-del-locale).
