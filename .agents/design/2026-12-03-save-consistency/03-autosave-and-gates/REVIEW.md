# Fase 03: lifecycle e verifiche future

## Implementazione

Profilo e Magazzino usano il modulo app-local `features/autosave`: una richiesta alla volta, coalescenza delle intenzioni accodate e rebase a tre vie prima di adottare la risposta canonica. I trigger e le etichette esistenti sono conservati. Una modifica locale successiva non viene persa; un campo cambiato anche da remoto ferma la coda senza acquisire nuove precondizioni.

Gli esiti incerti conservano la richiesta originale. Il recupero esplicito legge prima di riscrivere: valori desiderati confermano il commit senza secondo PUT, valori originali consentono lo stesso comando, valori incompatibili fermano la coda. Errori infrastrutturali non espongono diagnostica del provider. Nessun retry silenzioso.

La composizione protegge l'identità di sede/editor e usa contatori/epoch per sede: letture tardive scartate, invalidazioni durante un invio recuperate dopo la risposta, niente notifiche o nuovi PUT da editor dismessi. La notifica di successo richiede stato coerente e bozza completamente confermata. Navigazione e chiusura continuano a proteggere la bozza.

AGENTS e README proprietari stabiliscono il contratto da definire per ogni futura scrittura e i test di concorrenza pertinenti. Nessuna eccezione ai confini dei moduli.

## Verifica locale

Test scritti indipendentemente da requisiti e contratto, prima dell'implementazione; regressioni osservate in rosso. Suite admin finale: 384 test riusciti, zero skip, 67 file. Lint, typecheck, build admin e quattro test del controllo architettura riusciti. Revisione indipendente finale senza difetti concreti.

Browser Magazzino: cinque casi riusciti, compreso perdita reale della risposta dopo commit, riconciliazione in lettura senza secondo PUT e conservazione dopo reload. Calendario: due casi riusciti (checkout e conflitto con bozza). Navigazione/rimozione: tre casi riusciti. Totale dieci test browser pertinenti riusciti, zero skip. Il difetto layout Box preesistente resta separato per scelta esplicita di Andrea; non viene dichiarato corretto o riclassificato come test riuscito.

## Migrazione e online

La fase modifica solo lifecycle, adattatori ed editor admin: nessun cambiamento di schema o conversione dati. La migrazione dei due form è inclusa nel codice. Migrazione schema idempotente rieseguita il 3 dicembre sul solo pizzaos_test: modalità entities, scritture aperte e permessi invariati, nessun bootstrap o conversione. Risultati online e SHA di rilascio saranno registrati dopo pubblicazione, distinti dai test locali. Le durate HTTP aggregate non separano rete e server e non dimostrano una causa della lentezza originale.
