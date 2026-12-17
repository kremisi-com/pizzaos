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

## Storico locale XMenu per le previsioni

I file privati restano sul computer della sede, fuori da Git. Usare una cartella per periodo con `ordini.csv` e, dove presente, `ordini (1).csv`. Verificare che gli orari siano locali e che le modalità diverse da «Consegna a domicilio» corrispondano al ritiro. Indicare il nome esatto della categoria pizza. L'applicazione della categoria del laboratorio ad altre pizzerie richiede una verifica.

```powershell
python -B scripts/delivery-lab/xmenu_aggregate.py --category "CREA LA TUA PIZZA" --output "$privato/aggregati.json" "$privato/periodo1" "$privato/periodo2"
pnpm --filter @pizzaos/checkout-api analytics:xmenu "$privato/aggregati.json" "$sede"
```

Il primo comando scrive soltanto un file nuovo. Il secondo verifica il formato e mostra conteggi senza scritture. Per la sola amministrazione locale, configurare `XMENU_LOCAL_WAREHOUSE_URL` con il ruolo proprietario della tabella del warehouse a 127.0.0.1, `XMENU_EXPECTED_DATABASE` con il nome del database e `XMENU_AUTHORIZED_STORE_ID` con la sede autorizzata già pubblicata. Confermare dopo aver controllato l'anteprima.

```powershell
pnpm --filter @pizzaos/checkout-api analytics:xmenu "$privato/aggregati.json" "$sede" --confirm
```

L'importazione conserva i conteggi per quarto d'ora e modalità nella sola epoca corrente del warehouse. Una giornata già presente deve coincidere interamente. Ripetendo lo stesso comando dopo una risposta persa, le righe identiche restano immutate. Una giornata discordante interrompe tutta l'operazione. Nessuna modifica alle vendite o ai contatti.

La copertura in JSON riguarda le date di ricezione e comprende il conteggio degli ordini sorgente. Le fasce riguardano soltanto i confermati, per orario di servizio oppure di ricezione se assente. `estimatedTimeOrders` misura gli orari sostitutivi. `pizzas: null` indica dettaglio mancante anche parzialmente nella fascia. Nessuna riga per giornate senza osservazioni. Controllare manualmente i limiti temporali delle esportazioni, perché un periodo intero mancante agli estremi non è distinguibile da uno storico più breve.

Test con soli dati sintetici tramite `python -B scripts/delivery-lab/test_xmenu_aggregate.py` e `pnpm --filter @pizzaos/checkout-api exec vitest run src/analytics-warehouse/xmenu-import.test.ts`. Il secondo richiede il PostgreSQL locale di test per verificare la scrittura concorrente.
