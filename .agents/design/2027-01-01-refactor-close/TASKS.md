- [x] **apps**: separare logica e interfaccia
- [x] **checkout-api**: ridurre le responsabilità del servizio
- [x] **group**: isolare identità, proiezioni e ricevute
- [x] **entity-ordering-storage**: separare lettura e proiezioni per sede
- [x] **scripts**: verificare debito residuo e prevenire regressioni
- [x] **tests**: consolidare le suite e verificare i casi del menu
- [x] **docs**: aggiornare fonti, inventario e checklist di collaudo

## Riscontri

- Il [confronto](../../../docs/quality-audit.md) distingue regressioni bloccanti e complessità residua. Il [collaudo](../../../docs/testing/refactor-close.md) resta ad Andrea.
- Revisione indipendente di transazioni, isolamento e ricevute senza rilievi bloccanti. Il confronto di catalogo e carrello ha coperto 2.070 esempi e quello dei webhook 80 simulazioni locali.
- La revisione del client ha rilevato un errore tardivo dopo una lettura valida. Riprodotto prima della correzione, superati poi i sette casi di concorrenza. La revisione successiva ha confermato la correzione.
- La prima versione del controllo qualità compensava aggiunte e rimozioni della stessa categoria. Il confronto per impronta corregge il problema. Quattro test e seconda revisione superati.
- Verificati 49 casi del menu, incluse le quattro regressioni di partenza. Il flusso di magazzino mantiene la tolleranza di tre pixel. Le sei configurazioni consolidate conservano le 52 prove elencate.
- Rischio critico. Le verifiche complete di CI, coda e rilascio sono associate ai rispettivi SHA su GitHub. I risultati locali non certificano la pubblicazione o gli incassi con provider reali.
