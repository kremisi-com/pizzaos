# Tester percorso rider

`/tester/rider-path` è una pagina del dominio admin, riservata alla sessione operativa di un operatore di sede o superadmin. La route riusa i controlli server dell'area admin.

L'esempio ripristinabile parte alle 19:15 con 15 km/h effettivi in linea d'aria, 3 minuti per cliente, 4 minuti per sosta di ritiro e timeslot da 30 minuti. L'operatore modifica coordinate, timeslot, orologio e stato dei singoli ordini ed esegue le tappe del giro suggerito. Lo scenario e il registro cronologico restano in memoria nella pagina.

«Aggiungi ordine simulato» assegna coordinate riproducibili a varie distanze dal centro della mappa e lo stato «Da ritirare». Usa le fasce e la capienza del calendario della sede selezionata nell'admin, a partire dalla data locale della sede. La sessione copre le fasce consecutive della stessa giornata. L'ora simulata individua la sessione in corso o la prossima della giornata. Il generatore favorisce la prima fascia con posto e può scegliere fasce successive della stessa sessione. Quando i posti finiscono, segnala l'esito senza aggiungere una tappa. «Aggiungi tappa» permette il posizionamento manuale.

«Importa CSV» carica solo gli ordini del file nel giorno simulato corrente. Il tester conserva l'ora e i parametri del giro, usa le fasce esatte del file e inizializza gli ordini nello stato «Da ritirare». L'orario di ricezione, se presente, si vede sulla scheda. Il file viene letto nel browser e tutte le righe devono essere valide prima della sostituzione. «Ripristina esempio» riapre lo scenario iniziale.

Il file è UTF-8, con un ordine per riga. Sono accettati punto e virgola o virgola come separatore, virgolette e colonne aggiuntive. Servono `id`, `latitudine`, `longitudine`, `inizio_fascia` e `fine_fascia`. `ricevuto_alle` è facoltativa. Gli orari usano `HH:mm` e la fine dell'ultima fascia può essere `24:00`.

~~~csv
id;ricevuto_alle;inizio_fascia;fine_fascia;latitudine;longitudine
1;18:43;19:00;19:30;45,613736;8,849393
~~~

Il marker della consegna e la scheda condividono il selettore dei timeslot. Il primo clic seleziona uno slot e il secondo estende la selezione includendo tutti gli slot intermedi. Una nuova tappa manuale parte dal timeslot corrente. La durata globale della griglia manuale, da 1 a 120 minuti, viene applicata alla conferma del campo e conserva le selezioni compatibili. Negli altri casi si richiede una nuova selezione. Le fasce assegnate automaticamente conservano l'orario configurato dalla sede finché l'operatore sceglie una nuova fascia. Il cambio di modalità di posizionamento mantiene il ritaglio, lo zoom e l'inquadratura della mappa.

Il calcolo condivide distanza e motore temporizzato con il [giro operativo](../rider-path/README.md). Il tester confronta anche il giro a bordo con le varianti con ritiro. La fascia vincola l'anticipo. Se inserire puntualmente il nuovo carico richiede di peggiorare un ordine già a bordo, il tester mostra il conflitto, conserva il giro di base e visualizza l'alternativa scartata. Il livello OpenStreetMap inquadra Busto Arsizio. Le richieste alla cartografia caricano soltanto le tile della vista.

Il «Benchmark percorsi» confronta il giro suggerito da PizzaOS con ordine di arrivo, tappa più vicina e prima scadenza della fascia. Mostra chilometri in linea d'aria, consegne in ritardo sul totale e minuti complessivi di ritardo. Le righe usano tutte le consegne incluse nel giro suggerito, con le consegne già in corso in testa e gli stessi blocchi prima e dopo il ritiro. L'ordine di arrivo usa `ricevuto_alle` quando presente e segue l'ordine delle tappe per gli ordini senza tale dato, dopo quelli con orario.

[Simulazione con fasce e ritiri](../../../../../.agents/design/2026-12-07-rider-timed-tester/design.md) · [Timeslot nel tester](../../../../../.agents/design/2026-12-07-tester-timeslots/design.md) · [Ordini simulati e capacità](../../../../../.agents/design/2026-12-08-rider-simulated-orders/design.md) · [Test dei timeslot](../../test/rider-tester-timeslots.contract.test.ts)
