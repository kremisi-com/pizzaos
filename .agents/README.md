# Documentazione di lavoro per gli agenti

Per il codice partire dal README del modulo e dalle sue istruzioni locali, come previsto da [AGENTS.md](../AGENTS.md). Per una domanda sul prodotto seguire l’[inventario dei flussi](product-definition/flow-inventory.md) fino alla specifica e alle sole [decisioni](product-definition/decisions.md) coinvolte. Una scelta ancora necessaria sospende la parte che ne dipende. Per aggiornare le fonti seguire il [workflow di manutenzione](product-definition/README.md#manutenzione-nella-stessa-modifica).

## Procedure

- Per lo sviluppo applicare la [procedura SDD](skills/spec-driven-development/SKILL.md). Per modifiche strutturali affiancare le [regole di refactoring](skills/repository-refactoring/SKILL.md).
- Per il [coordinamento in sola lettura](skills/pizzaos-coordination/SKILL.md) usare il [mandato](product-definition/coordination/README.md) e il [protocollo degli specialisti](product-definition/coordination/specialists.md). L’esecuzione autonoma ha un [mandato separato](../scripts/coordinator/execution.md).
- Per importare una pizzeria seguire la [procedura dedicata](skills/pizzaos-import-pizzeria/SKILL.md).

## Stato e storico

Lo [stato del sistema](product-definition/current-state.md) delimita le verifiche. La [roadmap](product-definition/roadmap.md) raccoglie il lavoro residuo. I [design datati](design/) e l’[archivio POC](archive/README.md) conservano il contesto storico. Le fonti correnti hanno precedenza. Non spostare o cancellare l’archivio POC finché ogni parte utile non è migrata o esplicitamente scartata.

Per misurare il debito tecnico consultare la [procedura di inventario e confronto incrementale](../docs/quality-audit.md).
