# Punto zero dei dati di sviluppo

Procedura amministrativa del servizio, distinta dalla bonifica parziale dei gruppi. Non è esposta dal pannello o da HTTP. Nessuna modifica delle regole commerciali o dei provider esterni.

## Anteprima e applicazione

Usare una connessione owner diretta e un file locale ignorato per le credenziali. Il comando richiede `PIZZAOS_ENVIRONMENT=test`, `DATABASE_URL` con database `pizzaos_test`, `PIZZAOS_SUPERADMIN_EMAILS` della configurazione operativa e `PIZZAOS_RESET_EXPECTED_HOST` verificato sul branch Neon desiderato. Non inserire credenziali negli argomenti o nei log.

```text
pnpm --filter @pizzaos/checkout-api data:reset-development --store-id=verifica-online
pnpm --filter @pizzaos/checkout-api data:reset-development --store-id=verifica-online --apply --expected-fingerprint=<impronta-anteprima>
```

Prima dell'applicazione verificare progetto/branch/host, contatori dell'anteprima e approvazione del perimetro. Il comando non crea backup: la scelta di eseguire senza copia deve essere esplicita. Produzione, locale, demo, altri branch e backup preesistenti non vengono ripuliti da questo comando.

Sono richiesti storage `entities`, scritture aperte e nessun job `pending`/`running`. Una tabella applicativa nuova e non classificata blocca la procedura. Un'impronta diversa richiede una nuova anteprima e revisione dei conteggi. Errori o timeout prima del commit annullano tutto; nessun retry automatico dell'applicazione.

## Conservazione e cancellazione

Conserva esattamente sede scelta, ingredienti/giacenze correnti, prodotti, ricette, prezzi, bozze, calendario protetto, configurazione promozionale, rider e immagini della sede. Mantiene identità e collegamenti OAuth degli operatori/rider di quella sede e dei superadmin; le abilitazioni senza account restano valide per il prossimo accesso.

Conserva anche registrazione, collegamento Stripe e fatture del canone della sede scelta. La presenza di altre registrazioni blocca il reset, perché eliminare i relativi dati locali lascerebbe eventuali abbonamenti Stripe senza collegamento.

Elimina tutte le altre sedi e i relativi cataloghi/immagini/grant; identità esclusivamente clienti; contatti, preferenze, sessioni e token di accesso anche dello staff. Ordini, gruppi, partecipanti, pagamenti, rimborsi, riserve, idempotenza, statistiche, punti/benefici cliente, email, push, code e risorse storiche vengono cancellati. La configurazione promozionale resta, lo storico di utilizzo riparte vuoto. Le giacenze configurate non vengono ricostruite dagli ordini eliminati.

Il reset revoca anche le concessioni e i token MCP. Gli operatori conservati ricollegano Codex tramite il normale accesso al pannello.

Tutte le tabelle applicative vengono bloccate esclusivamente nella stessa transazione: questo drena/esclude scritture economiche, sessioni e receipt webhook durante l'intervento. Nessun job attivo è ammesso. La procedura non contatta Stripe/SMTP/push. Alla riapertura un evento tardivo del provider può registrare una nuova receipt tecnica; i riferimenti economici eliminati non sono più risolvibili. Gli eventuali nuovi accessi e ordini successivi al reset sono nuovi dati.

Anche snapshot congelato e manifest vengono riscritti con il solo stato rimasto. Il reset elimina tutte le condivisioni della posizione del rider e le relative revisioni. Gli indici sono ricostruiti, le altre revisioni realtime superstiti non arretrano e i grant orfani sono eliminati. Il confronto integrale di configurazione, identità OAuth e byte immagini prima del commit deve coincidere. Schema e privilegi restano invariati, modalità finale `entities`, scritture aperte e finestra rollback precedente chiusa.

## Verifica

`src/reset-development-data.contract.test.ts` verifica PostgreSQL reale: anteprima senza effetti, guardie, impronta obsoleta, concorrenza, rollback dopo errore tardivo, conservazione dei dati e accessi staff, assenza di storico e provider invocati. Il report contiene solo conteggi e impronte; non è una copia recuperabile.

Dopo l'esecuzione verificare catalogo pubblico, assenza delle sedi eliminate, accessi staff, storico vuoto e assenza di code pendenti, senza creare ordini di prova. Registrare separatamente prove locali, risultato SQL e verifiche HTTP nel registro online.

La manutenzione del gestionale conserva i dati globali della landing, inclusi pubblicazioni, bozze, immagini, contatti commerciali e risultati degli esperimenti. Questi dati appartengono alla piattaforma e sono distinti dai clienti delle singole sedi. La protezione tramite impronta comprende anche le tabelle del CMS.
