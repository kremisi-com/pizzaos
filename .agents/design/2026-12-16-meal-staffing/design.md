# Personale per pranzo e cena

## Requisiti e accettazione indipendente (rischio critico)

Nel passaggio Regole dell’onboarding e nello stesso editor settimanale il gestore indica pizzaioli e rider per pranzo e cena. Quattro valori bastano per i giorni aperti. Una sede solo serale non richiede valori per pranzo. Il calendario continua a determinare le aperture. Il gestore può differenziare un giorno, una fascia e una data senza riscrivere gli altri servizi. I turni reali restano distinti dai posti previsti.

* Un pranzo con un pizzaiolo e zero rider permette ritiro e impedisce consegna. A cena con un posto libero la prenotazione anticipata è possibile anche senza nominativi. Zero pizzaioli blocca la nuova preparazione.
* Una persona nominata su un posto previsto non abilita due consegne simultanee. Nessun posto genera identità, assegnazioni o partenze. Una chiusura o un turno parziale non rende prenotabile un intervallo scoperto.
* Una deroga del sabato non altera venerdì, il sabato seguente o il servizio opposto. Modificare i default non sovrascrive personalizzazioni esplicite. Le configurazioni precedenti mantengono le disponibilità fino a scelta esplicita.
* Le modifiche non cancellano ordini. La conferma rivaluta la disponibilità. Il ritiro resta indipendente dai rider.

## Contratto

Checkout API, setup e saveSettings della sede con i permessi esistenti. Calendario in sola lettura. Default in planning, deroghe in week ed exceptions. Ogni blocco inviato usa expected/value e viene verificato e applicato con gli altri in una transazione. Omissione conserva il blocco, null vietato. L’assenza di una personalizzazione eredita il valore generale. Ordine degli oggetti irrilevante, sequenza degli array significativa. Validare numeri interi 0–40 e intervalli locali non sovrapposti. Una precondizione obsoleta respinge l’intera patch.

## Disegno interno e recupero

Riutilizzare il salvataggio esplicito, la protezione delle bozze e la rilettura della composizione. Durante la scrittura impedire ulteriori modifiche, scartare letture tardive e isolare per sede. Dopo esito incerto riconciliare prima di riprovare, conservando bozza e precondizioni se la rilettura non coincide. Nessuna modifica automatica al calendario o all’attivazione della pianificazione. Il checkout calcola i posti temporanei per la sola simulazione. La bacheca assegna esclusivamente persone reali.

## Risultati locali

- Accettazione indipendente prima del completamento. Riesame generale e specialistico con correzioni verificate per ereditarietà delle deroghe, fasce nascoste, rientri durante cambi turno, suggerimenti, rilettura dopo salvataggio e preparazione di durata zero. Nessun blocco residuo segnalato.
- Build Admin e API, lint e tipi Admin/API/domain, tipi fixture, confini architetturali e copertura MCP superati. Admin, client e dominio con 1.623 test passati. API con PostgreSQL 18 isolato, 2.268 test passati nella suite principale, benchmark rieseguito con Node 24, suite con timeout e prove opzionali rieseguite separatamente con i database di test. Tutti i casi recuperati. Verificata anche la competizione tra due conferme per un solo posto.
- Browser locale con 8 scenari bacheca, inclusa riapertura delle impostazioni su viewport da 390 px, e 10 scenari di pnpm e2e:pilot. La pubblicazione e il collaudo con il gestore richiedono evidenza distinta.
