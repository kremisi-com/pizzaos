# Verifica locale

La decisione di prodotto è nel [registro](../../product-definition/decisions.md#visualizzazione-operativa-e-pianificazione). Il ramo include vista Admin, contratto dominio, transazioni Checkout API e motore di percorso condiviso. La riprogrammazione mantiene la fascia confermata separata dal preventivo.

## Controlli

- Il [contratto HTTP](../../../services/checkout-api/src/operational-board.http.contract.test.ts) verifica permessi, aggiornamenti indipendenti, capacità condivisa, aggiunte e stato aggregato, stima stradale iniettata, nuovo orario e partenza. I tre casi PostgreSQL 18 usano schemi isolati e due repository per simulare operatori e risposte concorrenti.
- Il [browser](../../../tests/e2e/operational-board.spec.ts) verifica tre scenari, tra cui otto schede a 1440 × 900, le due fasce del superadmin e il recupero di una risposta persa.
- Build, lint e typecheck Admin riusciti. La prima suite Admin ha avuto un timeout in Menu e Box, recuperato nell'esecuzione isolata. La suite client ha superato 790 test. Build, lint, typecheck del servizio e le regressioni mirate di ordine, rider e conversione sono state verificate localmente.

L'integrazione con i tempi stradali è verificata con dati iniettati. Il collaudo con chiave Google, dispositivi e giri reali appartiene al pilota.
