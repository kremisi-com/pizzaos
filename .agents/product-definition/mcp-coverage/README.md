# Decisioni sulla copertura MCP

Ogni variazione che tocca una funzionalità richiede una decisione sulla sua copertura MCP. I registri [operatore](../../../services/checkout-api/src/mcp/registry.ts) e [cliente](../../../services/checkout-api/src/mcp/customer/registry.ts) associano ogni azione a un contratto, al flusso proprietario, ai permessi e alle prove. I test confrontano ciascun registro con l'elenco restituito da un client MCP.

## Registrare una decisione

1. Eseguire `node scripts/check-mcp-coverage.mjs <base> --pending` dalla radice. Usare la base del proprio ramo. L’output riporta i percorsi modificati con l’impronta della versione effettiva. Per un percorso rimosso l’impronta è `deleted`.
2. Aggiungere un JSON a questa cartella con `schemaVersion: 1` e un array `decisions`. Ogni decisione ha `feature`, `reason`, `coverage`, `tools` e `changes`. Registrare `exposed` con i tool esposti, `panel` per il percorso nel pannello o `deferred` per una capacità rinviata. Per `panel` e `deferred` usare un array `tools` vuoto e spiegare la scelta.
3. Assegnare ogni oggetto restituito dal comando alla decisione relativa. Aggiornare le impronte dopo ulteriori modifiche ai file. Rieseguire `node scripts/check-mcp-coverage.mjs <base>` prima del commit.

Il controllo confronta i percorsi applicativi, i servizi, i pacchetti e i manifest di workspace. Rileva percorsi nuovi e rimozioni. Test e documenti aiutano a verificare la scelta e restano fuori dall’elenco dei sorgenti di prodotto modificati. La CI esegue il controllo nelle pull request e prima del rilascio del pilota.

## Verifiche locali

```powershell
node --test scripts/check-mcp-coverage.test.mjs
pnpm --filter @pizzaos/checkout-api exec vitest run --config ../../vitest.config.ts src/mcp
```

Il test di ciascun registro confronta schemi, permessi, prove collegate e contratti pubblici con il rispettivo `registry.test.contract.json`. Dopo una modifica intenzionale, allineare schemi e prove, verificare gli strumenti restituiti dal client e rigenerare il file impostando `PIZZAOS_WRITE_MCP_CONTRACT=1` per il solo test `registry.contract.test.ts` del registro interessato. Rieseguire il test con l’impostazione predefinita prima del commit.

Per le sole differenze di presentazione ammesse dal classificatore, CI verifica l'esenzione sul confronto Git pulito. Controllare anche il commit locale prima del push. Una differenza mista richiede le decisioni ordinarie. I contenuti della landing sono accessibili tramite il [contratto editoriale](../../../services/checkout-api/mcp-pilot.md#accesso-editoriale-della-landing).
