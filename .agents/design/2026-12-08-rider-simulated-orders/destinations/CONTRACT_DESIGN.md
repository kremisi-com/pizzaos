# Contratto del generatore

Il tester espone già il reducer locale seguente.

```ts
declare function initialSimulation(): Simulation;
declare function simulate(current: Simulation, action: SimulationAction): Simulation;
```

`add-simulated-order` sceglie una destinazione valida a ogni inserimento riuscito. In uno scenario che consente 16 inserimenti, tutti i punti sono distinti, entro 1 km dal centro di Busto Arsizio, con almeno un punto entro 400 m e uno oltre 700 m. `reset` ripristina la sequenza. La scelta delle coordinate non legge né scrive dati esterni.
