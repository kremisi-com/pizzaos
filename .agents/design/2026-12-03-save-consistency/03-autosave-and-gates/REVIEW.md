# Fase 03: lifecycle e verifiche future

## Implementazione

Profilo e Magazzino usano il modulo app-local `features/autosave`: una richiesta alla volta, coalescenza delle intenzioni accodate e rebase a tre vie prima di adottare la risposta canonica. I trigger e le etichette esistenti sono conservati. Una modifica locale successiva non viene persa; un campo cambiato anche da remoto ferma la coda senza acquisire nuove precondizioni.

Gli esiti incerti conservano la richiesta originale. Il recupero esplicito legge prima di riscrivere: valori desiderati confermano il commit senza secondo PUT, valori originali consentono lo stesso comando, valori incompatibili fermano la coda. Errori infrastrutturali non espongono diagnostica del provider. Nessun retry silenzioso.

La composizione protegge l'identità di sede/editor e usa contatori/epoch per sede: letture tardive scartate, invalidazioni durante un invio recuperate dopo la risposta, niente notifiche o nuovi PUT da editor dismessi. La notifica di successo richiede stato coerente e bozza completamente confermata. Navigazione e chiusura continuano a proteggere la bozza.

AGENTS e README proprietari stabiliscono il contratto da definire per ogni futura scrittura e i test di concorrenza pertinenti. Nessuna eccezione ai confini dei moduli.

## Verifica locale

Test scritti indipendentemente da requisiti e contratto, prima dell'implementazione; regressioni osservate in rosso. Suite admin finale: 384 test riusciti, zero skip, 67 file. Lint, typecheck, build admin e quattro test del controllo architettura riusciti. Revisione indipendente finale senza difetti concreti. Dopo rebase senza conflitti su a02d5b2, suite admin 384/384, lint, tipi, build e architettura rieseguiti con esito positivo sul candidato 9c5f8e6. I dieci browser restano riferiti al codice fase03 invariato prima del rebase.

Browser Magazzino: cinque casi riusciti, compreso perdita reale della risposta dopo commit, riconciliazione in lettura senza secondo PUT e conservazione dopo reload. Calendario: due casi riusciti (checkout e conflitto con bozza). Navigazione/rimozione: tre casi riusciti. Totale dieci test browser pertinenti riusciti, zero skip. Il difetto layout Box preesistente resta separato per scelta esplicita di Andrea; non viene dichiarato corretto o riclassificato come test riuscito.

## Migrazione e online

La fase modifica solo lifecycle, adattatori ed editor admin: nessun cambiamento di schema o conversione dati. La migrazione dei due form è inclusa nel codice. Migrazione schema idempotente rieseguita il 3 dicembre sul solo pizzaos_test: modalità entities, scritture aperte e permessi invariati, nessun bootstrap o conversione. Commit codice `9c5f8e62c7a82b93e5dcb9976af7fce62dc0e04c` su origin/main e sul branch di lavoro, verificato sul remoto. Admin `dpl_3CBaUT7LKVSaoDHwK1qTHMJGYifX` e API `dpl_HLhMa1gn4mPYcHZQnQXiT7FCE95F` Ready sulla stessa SHA, con alias pubblici corrispondenti. [Deploy](online-deployment.json). Le durate HTTP aggregate non separano rete e server e non dimostrano una causa della lentezza originale.


Smoke autenticato del 3 dicembre sul solo pilota test: otto richieste via proxy admin, inventory/profile a valori invariati 200, precondizione incompatibile 409. Digest semantico ingredienti invariato; sessione tecnica eliminata nel finally. Browser reale: Magazzino renderizzato e valore canonico conservato dopo reload, Profilo canonico e menu cliente della sede renderizzati; zero errori JavaScript e zero PUT di configurazione dal browser in sola lettura. Accesso admin, sessione anonima e health API rispondono 200. [Smoke](online-smoke.json), [health](online-health.json), [migrazione](migration.json).

Durate osservate su questa singola esecuzione: letture catalogo 376–660 ms; inventory a valore invariato 1316 ms; profile a valori invariati 2224 ms. Sono tempi complessivi del client tecnico via proxy, senza coda del form: rete e server non sono misurati separatamente. Non sono un benchmark né una prova della causa della lentezza iniziale. La coda e il numero di invii sono verificati nei test deterministici e browser locali; nessuna nuova telemetria di prodotto introdotta.

Il controllo online iniziale puntava al percorso inesistente /ordina/menu: corretto l'harness a /ordina, senza modifiche al prodotto. Una seconda esecuzione completava tutte le verifiche ma falliva stampando una variabile fuori scope: corretto il solo logging e rieseguito lo smoke intero con exit0. Le evidenze allegate provengono dall'esecuzione finale riuscita. Non sono stati ripetuti acquisti, pagamenti, email o consegne push.
