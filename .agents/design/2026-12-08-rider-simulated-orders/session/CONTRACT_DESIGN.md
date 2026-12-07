# Contratto della simulazione

```ts
interface SimulationSlot { starts: number; ends: number; capacity: number }
type AddSimulatedOrder = { type: "add-simulated-order"; slots: readonly SimulationSlot[] };
```

`simulate(current, action)` riceve finestre ordinate e non sovrapposte, espresse in minuti dalla mezzanotte del giorno di origine. La fine è esclusiva. `timeWindow(stop, slotMinutes)` espone l’intervallo assegnato alla tappa. Un tentativo a sessione piena lascia intatti scenario e percorso e registra il motivo. Il reducer aggiorna scenario, percorso e registro in un’unica transizione. L’inserimento richiede un calendario della sede autorizzata, un orario valido e spazio nella sessione. Lo scenario appartiene al tester e vive nella pagina. Il clic non invia una scrittura. Il reset svuota gli inserimenti locali.
