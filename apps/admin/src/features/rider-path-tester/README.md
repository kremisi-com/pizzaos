# Tester percorso rider

`/tester/rider-path` è una pagina del dominio admin, riservata alla sessione operativa di un operatore di sede o superadmin. La route riusa i controlli server dell'area admin.

L'esempio ripristinabile parte alle 19:15 con 15 km/h effettivi in linea d'aria, 3 minuti per cliente, 4 minuti per sosta di ritiro e timeslot da 30 minuti. L'operatore modifica coordinate, timeslot, orologio e stato dei singoli ordini ed esegue le tappe del giro suggerito. Lo scenario e il registro cronologico restano in memoria nella pagina.

«Aggiungi ordine simulato» assegna subito coordinate riproducibili nell'area della mappa, lo stato «Da ritirare» e il timeslot corrente. «Aggiungi tappa» permette il posizionamento manuale. Entrambe le azioni aggiornano lo scenario locale e il registro.

Il marker della consegna e la scheda condividono il selettore dei timeslot. Il primo clic seleziona uno slot e il secondo estende la selezione includendo tutti gli slot intermedi. Una nuova tappa parte dal timeslot corrente. La durata globale, da 1 a 120 minuti, viene applicata alla conferma del campo e conserva le selezioni compatibili con la nuova griglia. Negli altri casi si richiede una nuova selezione. Il cambio di modalità di posizionamento mantiene il ritaglio, lo zoom e l'inquadratura della mappa.

Il calcolo riusa la distanza dell'[area rider](../rider-path/README.md) e confronta il giro a bordo con le varianti con ritiro. La fascia vincola anche l'anticipo. Se inserire puntualmente il nuovo carico richiede di peggiorare un ordine già a bordo, il tester mostra il conflitto, conserva il giro di base e visualizza l'alternativa scartata. Il livello OpenStreetMap inquadra Busto Arsizio. Le richieste alla cartografia caricano soltanto le tile della vista.

[Simulazione con fasce e ritiri](../../../../../.agents/design/2026-12-07-rider-timed-tester/design.md) · [Timeslot nel tester](../../../../../.agents/design/2026-12-07-tester-timeslots/design.md) · [Test dei timeslot](../../test/rider-tester-timeslots.contract.test.ts)
