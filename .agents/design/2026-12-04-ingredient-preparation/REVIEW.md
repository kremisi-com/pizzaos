# Riesame — preparazione ingredienti e suggerimenti

## Perimetro approvato e implementato

4 dicembre 2026: tre schermate admin conformi alle ultime grafiche. Preparazione abituale in Magazzino; deroghe per ID ingrediente in ricetta prodotto/pizza con menu da freccia o tasto destro; preview con ricetta, parentesi post cottura/a parte e allergeni dentro Dettagli e scelte. Abbinamenti e impasto consigliato si aggiornano sul pubblicato, con expected per campo e controllo autorevole dei permessi. Precisazione Andrea applicata: consiglio impasto nascosto e rifiutato per pizze usate da Menu/Box, preservando regole economiche esistenti.

Nessuna migrazione DDL. Nuovi campi nello snapshot esistente; omissione della preparazione ingrediente equivale In cottura, omissione della deroga eredita Magazzino. Source pizza e proiezioni restano coerenti. La rimozione di un ingrediente da componenti condivisi conserva fratelli, dosi null e altre ricette tramite componente residuo locale al gusto.

## Verifiche locali

- Suite admin completa: 74 file, **451 test passati**.
- Suite client completa: 74 file, **565 test passati**.
- Suite dominio completa: 13 file, **158 test passati**.
- Contratti indipendenti feature servizio/dominio: **41 test passati** (39 servizio, 2 dominio). Ulteriori regressioni admin comprendono 14 scenari UI, 11 lifecycle suggerimenti, 6 inventario e 2 rimozione di componenti condivisi.
- Lint e typecheck admin, dominio e servizio riusciti. Build admin e servizio riuscite; controllo architettura riuscito dopo separazione del tipo foglia ExpectedChange.
- Browser: `pnpm exec playwright test --config playwright.ingredient-preparation.config.ts`, **2 scenari riusciti** a 1440 e 390 px, provider isolati. Verificati Magazzino → API → ricaricamento, chip freccia/tasto destro/Escape → salvataggio → pubblicazione, ricetta/allergeni, suggerimenti PATCH → dati canonici → ricaricamento e blocco consiglio impasto per pizza referenziata. Nessun errore JavaScript; popup entro il viewport. Sei screenshot nell'output locale `test-results/ingredient-preparation`.

La fase rossa indipendente ha preceduto l'implementazione servizio e UI. Riesame aggiuntivo ha prodotto regressioni rosse per annullamento del ricaricamento, componenti condivisi e base legacy; le correzioni sono state verificate dagli stessi test. Letture tardive, esiti incerti dopo commit, modifiche accodate indipendenti e discordanti e cambio risorsa/dispose sono coperti dal lifecycle comune e dai test dell'adapter.

## Limiti dell'evidenza

La suite completa del servizio ha registrato 1387 test riusciti, 64 falliti e 139 skipped: le 15 suite fallite richiedono PostgreSQL dedicato o incontrano autenticazione locale postgres non valida; non attestano un esito positivo delle prove database. I contratti nuovi e le suite senza dipendenza DB sono riusciti. Le prove browser usano repository/provider del fixture locale, non dimostrano concorrenza PostgreSQL reale.

Nessun deploy né verifica online eseguiti per questo incremento. Commit/push del sorgente e rilascio del runtime restano evidenze distinte. Le modifiche estranee presenti nel checkout sono conservate ed escluse dal commit della feature.
