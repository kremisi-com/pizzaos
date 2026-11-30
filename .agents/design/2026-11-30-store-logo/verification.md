# Verifica locale — 30 novembre 2026

Versione: incremento logo/footer applicato al commit base `2ca9c57931493010b4de1fd8a0bea75dae893531`, in checkout isolato dalle modifiche contemporanee al carrello. Nessuna nuova evidenza online né deploy manuale; il push segue il CI/CD già configurato.

## Approvato e implementato

Logo del locale in tutto il client, incluso accesso sul dominio assegnato; admin/demo conservano PizzaOS. Input PNG/JPEG/WebP fino a 5 MiB, massimo 512px, WebP qualità 80 con alpha e proporzioni preservate. Su richiesta successiva di Andrea, tutti i file vengono alleggeriti anche nel frontend. Controlli «Logo», «Carica logo», «Sostituisci logo», «Rimuovi logo». Footer comune con link alla landing sul solo PizzaOS.

## Controlli eseguiti

- Suite completa di admin, client, servizio, dominio e regressione brand: `pnpm exec vitest run apps/admin/src/test apps/client/src/test services/checkout-api/src packages/domain/src tests/brand-alignment.test.tsx --maxWorkers=2 --minWorkers=1` → 158 file passati, 1.518 test passati; 6 file/22 test PostgreSQL saltati perché manca il database dedicato.
- Dopo l'ultima correzione al lock: `store-logo.acceptance.test.ts` e `store-configuration-concurrency.test.ts` → 31 test passati. La suite logo include 19 scenari HTTP, con APNG, foto prodotto non ottimizzata e archivio con una sola connessione disponibile.
- Profilo: 9 test logo, inclusi bozza/retry, cambio sede, coda salvataggi e conferma indirizzo durante upload. Ottimizzazione frontend: 3 test. Identità/footer client: 5 test. Queste suite e il checkout carta sono passate anche separatamente.
- Lint e typecheck admin/client/checkout-api, build admin/client/checkout-api e `pnpm architecture:check` riusciti. Nessuna soppressione di errori aggiunta.
- `pnpm exec playwright test --config playwright.store-logo.config.ts` → 1 scenario completo passato: upload dal Profilo, trasferimento ridotto, persistenza al reload, dominio sede, accesso, menu, carrello/checkout con dock, ordini/profilo/gruppo e footer mobile/desktop, rimozione e fallback PizzaOS. Il routing dei domini usa esclusivamente il fixture locale.
- Immagine di prova 4.404.735 byte → 76.168 byte prima del trasferimento, circa 98,3% in meno. Il backend verifica e normalizza ancora il file. Nessuna generalizzazione del rapporto di compressione a tutti i loghi.

## Limiti dell'evidenza

Il fixture browser conserva dati/media in memoria. La persistenza PostgreSQL riusa snapshot JSON e archivio immagini esistenti, senza nuove tabelle; le prove su database reale e il collaudo dell'ambiente online non sono inclusi. Asset/screenshot e log locali sono artefatti ignorati da Git in `.codex/evidence/store-logo` e `.codex/` del checkout di verifica.
