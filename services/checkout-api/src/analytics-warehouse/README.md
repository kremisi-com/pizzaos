# Warehouse Analytics

Checkout API possiede l'export operativo e autorizza le letture per sede. Nel database analitico il worker consolida i fatti per ordine, fascia e giorno. Admin e Dot consumano aggregati pubblicati attraverso il servizio. Il worker usa un collegamento PostgreSQL dedicato per database e credenziali distinte da quelle delle richieste HTTP.

## Configurazione e privilegi

Configurare la coppia host/database attesa per ciascun collegamento con `ANALYTICS_WAREHOUSE_EXPECTED_SOURCE_HOST`, `ANALYTICS_WAREHOUSE_EXPECTED_SOURCE_DATABASE`, `ANALYTICS_WAREHOUSE_EXPECTED_WAREHOUSE_HOST` e `ANALYTICS_WAREHOUSE_EXPECTED_WAREHOUSE_DATABASE`. Gli ambienti di test e produzione usano risorse e credenziali proprie. Le connessioni owner dirette sono riservate ai comandi amministrativi.

| Configurazione | Privilegi nello schema assegnato |
| --- | --- |
| `DATABASE_URL` del servizio | La migrazione OLTP concede `SELECT` su `warehouse_source_state` e `analytics_store_brands`, `INSERT` sull'outbox e `USAGE` sulla sua sequenza. Le proposte usano `SELECT, INSERT, UPDATE` su `analytics_price_proposals`. |
| `ANALYTICS_WAREHOUSE_SOURCE_URL` del worker | `SELECT` su `warehouse_source_state` e `warehouse_export_outbox`. `UPDATE(lease_id, lease_until, delivered_at)` sull'outbox. |
| `ANALYTICS_WAREHOUSE_WRITER_URL` del worker | `SELECT, INSERT` su `warehouse_export_stage`. `SELECT, INSERT, UPDATE` su `warehouse_current` e `warehouse_publication`. `SELECT, INSERT, DELETE` su `warehouse_sales_snapshot`, `warehouse_products_snapshot` e `warehouse_slots_snapshot`. `SELECT` su `warehouse_store_calendar`, `warehouse_slot_activity` e `warehouse_xmenu_history`. `SELECT, INSERT` su `warehouse_forecast_runs` e `warehouse_slot_forecasts` per il calcolo previsionale. |
| `ANALYTICS_WAREHOUSE_READ_URL` del servizio | `SELECT` su `warehouse_publication`, `warehouse_daily_sales`, `warehouse_daily_products`, `warehouse_slot_activity`, `warehouse_store_calendar`, `warehouse_forecast_runs`, `warehouse_slot_forecasts`, `warehouse_menu_telemetry_epoch` e `warehouse_menu_interactions_daily`. |
| `ANALYTICS_WAREHOUSE_SOURCE_OWNER_URL` | Owner OLTP per le operazioni esplicite di inventario, baseline, confronto e ripristino. |
| `ANALYTICS_WAREHOUSE_OWNER_URL` | Owner del database analitico per installazione e migrazioni. |

Concedere anche `CONNECT` sul database e `USAGE` sullo schema ai ruoli limitati. Verificare che i ruoli analitici siano privi di privilegi di creazione o accesso alle altre tabelle. Assegnare le associazioni sede–marchio con il ruolo amministrativo OLTP, registrando la data di efficacia e verificando i filtri di sede subordinati ai permessi. L'ingresso eventi del menu usa un ruolo di scrittura dedicato sulla sua tabella aggregata, con `SELECT, INSERT, UPDATE` su `warehouse_menu_interactions_daily` e `SELECT` su `warehouse_menu_telemetry_epoch`.

Come owner OLTP, usare i parametri verificati di sede, giorno locale di entrata in vigore e identificativo marchio. Per cessare l'associazione registrare una nuova decorrenza con `NULL` come marchio.

```sql
INSERT INTO analytics_store_brands(store_id,effective_from,brand_id)
VALUES ($1,$2::date,$3);
```

## Baseline e confronto

1. Applicare la migrazione OLTP con il gate di rilascio del servizio. Installare lo schema analitico con `pnpm --filter @pizzaos/checkout-api analytics:warehouse --install --apply`, poi applicare e verificare i privilegi distinti.
2. Verificare destinazione e stato con `pnpm --filter @pizzaos/checkout-api analytics:warehouse --inspect`. Dopo migrazione e verifica del ruolo applicativo, confermare che l'archivio canonico per entità sia attivo (`active: true`). Attivare `ANALYTICS_WAREHOUSE_CAPTURE=true` sul servizio. Gli eventi diventano esportabili dopo il commit della baseline.
3. Eseguire `pnpm --filter @pizzaos/checkout-api analytics:warehouse --bootstrap --apply` in una finestra di manutenzione. Passare `--store=<id>` per ogni sede di un collaudo circoscritto. Per La Pizza Speciale e Il Ghiottone usare `--store=verifica-online --store=il-ghiottone-osio-sotto`. Il perimetro è salvato con la generazione e si applica al caricamento iniziale, all’export, alle letture e alla riconciliazione. Dopo la baseline verificare che una scrittura canonica di una sede inclusa produca un evento. La baseline acquisisce un lock condiviso sui record operativi con timeout breve di acquisizione. Rileggere lo stato tramite `--inspect` in caso di esito incerto. Gli ordini storici privi di journal terminale non producono vendite con date ricostruite.
4. Avviare `pnpm --filter @pizzaos/checkout-api analytics:warehouse --sync` fino a pubblicazione e svuotamento dell'arretrato. Su un piano Vercel compatibile impostare `ANALYTICS_WAREHOUSE_VERCEL_CRON=true` al build per emettere `*/5 * * * *` nel deployment prebuilt. Con l'opzione disattivata si può eseguire il worker manualmente o con uno scheduler esterno. L'endpoint usa `ANALYTICS_WAREHOUSE_CRON_ENABLED=true` e `CRON_SECRET`. Verificare compatibilità del progetto e cadenza effettiva delle invocazioni nel pilota senza sessioni Admin aperte. Ogni ciclo elabora lotti limitati con lease e interrompe il lavoro senza completare lotti incerti.
5. Con la sorgente quieta e la coda svuotata, eseguire `pnpm --filter @pizzaos/checkout-api analytics:warehouse --reconcile`. Il confronto usa la sede e il giorno locale per conteggi, vendite nette, quantità e denominazione prodotto più recente. `matches: true` indica parità. Uscita 2 indica una pubblicazione non confrontabile o differenze. Ripetere dopo nuovi ordini, annullamenti e rimborsi. Attivare `ANALYTICS_WAREHOUSE_USE_PUBLISHED_REPORT=true` dopo la parità e le prove di accesso tra sedi.

## Ripresa e reset

Ogni evento contiene soltanto i campi analitici ammessi e una revisione assegnata dall'outbox. La transazione analitica salva staging, fatti e aggregati. Il worker conferma la consegna alla sorgente dopo il commit. Dopo un'interruzione, attendere la scadenza del lease e riprendere la stessa coda. La chiave evento deduplica l'applicazione e la revisione conserva lo stato più recente per entità. Verificare il heartbeat, l'età della riga in attesa più vecchia, l'arretrato e la parità dei totali. Conservare il report operativo se la candidata presenta divergenze.

Il reset di sviluppo ruota l'epoca operativa, rimuove outbox e proposte di prezzo e conserva le associazioni dei marchi. I lettori richiedono l'epoca corrente. Dopo il reset, eseguire baseline, sincronizzazione e riconciliazione. Per rifare esplicitamente la baseline di un ambiente test già inizializzato usare `--bootstrap --reset --apply` con `PIZZAOS_ENVIRONMENT=test` sul database test riconosciuto dal servizio. Le epoche analitiche precedenti restano archiviate fisicamente secondo la politica di conservazione da configurare per l'ambiente.

Il primo ciclo idoneo dalle 03:00 locali considera la previsione per il giorno seguente con il calendario corrente della sede e le eccezioni registrate. Il comando `pnpm --filter @pizzaos/checkout-api analytics:forecast --publish` esegue quel controllo in modo esplicito. La capacità deriva dalla configurazione osservata e l'occupazione dalla proiezione canonica. La baseline e i cambi di calendario osservano le finestre configurate entro l'orizzonte operativo. Le variazioni di occupazione aggiornano le fasce coinvolte. Una fascia futura solo in calendario contribuisce alla capacità nominale della previsione. Una fascia storica mai osservata rimane priva di un campione di domanda. Misurare i vuoti di copertura prima di usare la previsione su una nuova sede.

## Previsioni a sette giorni

Prima di attivare il calcolo aggiornare lo schema con il comando di installazione sopra e concedere al worker la lettura della tabella degli aggregati XMenu. Il ruolo HTTP legge soltanto l'emissione già pubblicata. L'importazione dedicata usa il ruolo amministrativo. Il cambio di epoca isola anche l'importazione, che non viene trasportata in una nuova baseline.

Lo stesso ciclo salva in `warehouse_forecast_runs.weekly` le stime immutabili per pranzo e cena, divisi all'ora configurata per il personale o alle 16 in assenza di configurazione. Il pannello della singola sede mostra i servizi aperti di domani e dei sei giorni seguenti. La capacità somma i posti forno liberi configurati nei cicli del servizio, esclusa la riserva. Il rischio confronta le unità forno con questa capacità nominale. Non dimostra la fattibilità delle singole fasce o dei turni.

Si contano una volta gli ordini accettati fino al completamento, secondo l'ultima finestra confermata. La presenza di ordini nativi nello stesso servizio esclude la fonte esterna. Una giornata senza riscontri rimane sconosciuta. Lo storico importato conserva il numero di orari stimati. Vecchi eventi senza dettaglio, reparti non assegnati e prodotti non riconoscibili non producono zeri fittizi. Gli ordini rifiutati e le richieste precedenti a uno spostamento non sono inclusi nella stima.

Su 120 giorni si selezionano gli stessi giorni della settimana antecedenti alla data di emissione. Servono almeno quattro rilevazioni per metrica. Si confrontano media e mediana degli ultimi quattro campioni e ultimo campione sugli ultimi otto giorni confrontabili con almeno quattro osservazioni precedenti. Prima di quattro confronti si usa la media. L'intervallo osservato è empirico. Le prenotazioni sono un minimo e gli scenari di carico portano il totale stimato al 120% e al 140%. Il riepilogo distingue le prove retrospettive dai confronti tra emissioni congelate e consuntivi nativi degli ultimi 31 giorni a parità di orizzonte e separazione dei servizi.

Il riepilogo verifica la partecipazione al marchio sia alla data locale di emissione sia a quella del servizio. Uno spostamento di marchio futuro esclude i giorni successivi alla cessazione. Il carico prenotato incompleto conserva la somma minima conosciuta per metrica e segnala `bookedIncomplete`. Quando mancano unità forno il rischio resta sconosciuto, salvo superamento già rilevabile. I campioni incompleti non addestrano la metrica interessata.

## Verifiche

Le prove PostgreSQL dedicate coprono rollback dell'export, minimizzazione dei campi, risposta persa dopo il commit analitico, revisioni fuori ordine e pubblicazione atomica di una nuova epoca. Il contratto del reset verifica la rotazione dell'epoca con conservazione del marchio. Verificare la coda reale, la freschezza, l'impatto sul checkout e il ripristino del warehouse nell'ambiente pilota prima di abilitare la lettura pubblicata.
