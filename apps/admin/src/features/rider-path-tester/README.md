# Tester percorso rider

`/tester/rider-path` è una pagina del dominio admin, riservata alla sessione operativa di un operatore di sede o superadmin. La route riusa i controlli server dell'area admin.

L'esempio ripristinabile parte alle 19:15 con 15 km/h effettivi in linea d'aria, 3 minuti per cliente e 4 minuti per sosta di ritiro. L'operatore modifica coordinate, fasce, orologio e stato dei singoli ordini ed esegue le tappe del giro suggerito. Lo scenario e il registro cronologico restano in memoria nella pagina.

Il calcolo riusa la distanza dell'[area rider](../rider-path/README.md) e confronta il giro a bordo con le varianti con ritiro. La fascia vincola anche l'anticipo. Se inserire puntualmente il nuovo carico richiede di peggiorare un ordine già a bordo, il tester mostra il conflitto, conserva il giro di base e visualizza l'alternativa scartata. Il livello OpenStreetMap inquadra Busto Arsizio. Le richieste alla cartografia caricano soltanto le tile della vista.

[Requisiti e contratto](../../../../../.agents/design/2026-12-07-rider-timed-tester/design.md) · [Test indipendenti](../../test/rider-timed-tester.contract.test.ts)
