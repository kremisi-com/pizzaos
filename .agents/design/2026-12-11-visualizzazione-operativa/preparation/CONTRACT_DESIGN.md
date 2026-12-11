# Contratto preparazione

Operazioni setup/saveSettings/board/updateWork di `OperationalBoardApi` in `packages/domain/src/operational-board.ts`. Un patch contiene coppie expected/value per campo. Omissione conserva. I valori null previsti azzerano il singolo valore. La transazione verifica accesso, versione dello smistamento, stato atteso del reparto e capacità condivisa e applica insieme la proiezione dell'ordine. Conflitto con input obsoleto o gruppo occupato rifiutato. Il token è `OperationalBoardOrder.routingToken` e rimane stabile finché righe e regole congelate non cambiano.
