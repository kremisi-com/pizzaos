# Laboratorio locale di cucina e consegne

Python 3.11+ senza librerie esterne. Eseguire dalla radice con i due export già disponibili in una cartella privata, esterna a Git, su filesystem locale con hard link. Nessun accesso al gestionale. Non condividere l'HTML, contiene la cronologia pseudonimizzata. Non versionare ingressi o risultati.

```powershell
pnpm lab:delivery:test
pnpm lab:delivery D:/privato/ordini.csv D:/privato/dettagli.csv D:/privato/prova.html --seeds 20
```

Entrambi i file sono CSV UTF-8 separati da punto e virgola, rispettivamente 35 e 41 colonne. Il tracciato e le intestazioni necessarie sono verificati in [sample.py](sample.py). Solo confermati con almeno una pizza, chiave giorno e progressivo univoca, quadratura dei dettagli e totale. Il servizio confermato determina il giorno di pianificazione. Arrivi arrotondati al minuto successivo, ordinamento stabile a parità di secondo. Giorni civili locali da 1440 minuti, senza cambio di fuso o servizio a cavallo della mezzanotte. Gli orari sono ipotesi disponibili all'arrivo. Il file non misura quando è stata decisa una riprogrammazione. Il comando rifiuta input incompatibili o output già esistente. Correggere gli ingressi o scegliere un nuovo percorso.

| Argomento | Default | Significato |
|---|---:|---|
| --category | CREA LA TUA PIZZA | Categoria esatta delle righe pizza |
| --oven | 6 | Posti condivisi per infornata |
| --cycle | 5 | Minuti per ciclo, griglia da mezzanotte |
| --prep | 5 | Minuti di anticipo, senza limite di personale |
| --riders | 2 | Turni giornalieri completi |
| --shift | 0 1440 | Inizio e fine in minuti. Ripetere una volta per rider in sostituzione di --riders |
| --bag | 8 | Pizze per giro |
| --speed | 18 | km/h |
| --stop | 3 | Minuti per tappa |
| --age | 25 | Minuti dalla prima uscita forno all'ultimo arrivo del giro |
| --limit | 5 | Soglia di confronto per quarto d'ora |
| --seeds | 5 | Numero di geografie, semi consecutivi da 1 |

La soglia per ordine è un confronto semplificato, non una replica del checkout. Ogni richiesta viene valutata con le sole prenotazioni precedenti. Si cerca una collocazione per l'intero carrello. Il forno usa i cicli più tardi liberi. Un ritiro deve essere pronto all'inizio. Per il domicilio si prova il viaggio singolo o si aggiunge una seconda tappa in entrambi gli ordini prima della preparazione. Si minimizzano km aggiuntivi, tempo rider e poi orario di arrivo. Il rientro occupa il turno. La ricerca euristica può mancare piani fattibili. Il codice non risolve l'ottimo globale e non prenota capacità online.

Le direzioni sono sintetiche uniformi a raggio osservato. Ogni indirizzo è trattato separatamente, anche se ricorrente. Le tratte sono segmenti, il movimento è interpolato. Stesse direzioni fra strategie a parità di seme. Ogni scenario di consegna parte dall'orario confermato e prova finestre semiaperte di 15, 30 o 60 minuti troncate a fine giornata. La proposta considera tre inizi a 15 minuti di distanza e ipotizza adesione completa. I ritiri senza orario sono esclusi salvo nella prova +20. Il modello non include altri reparti, turni dei pizzaioli, traffico, code esterne, sconti o clienti persi.

Le mediane per colonna possono provenire da simulazioni differenti. Confrontare anche il numero di ordini pianificati prima di interpretare i km. La vista oraria ricostruisce le decisioni già prese, le tabelle finali riassumono il giorno e la settimana. Nessun indicatore è un consuntivo del servizio reale.
