# Riesame promozioni attivabili — 4 dicembre 2026

## Risultato

Implementati elenco/editor Marketing, autosalvataggio expected/value, pubblicazione separata, duplicazione/sospensione/ordine, anteprima mobile con palette sede, immagini caricate/ritagliate o generate tramite workflow menu. Client con carosello, elenco, dettaglio e configuratore esistente; attivazioni personali prodotto/Menu/Box, anche da categorie nascoste, una unità ripetibile. Condizioni e scelte congelate, disponibilità corrente, prezzi canonici, gruppi/anticipi, trasferimenti e snapshot ordine.

La pubblicazione menu conferma l'impatto e sospende le offerte invalidate nello stesso commit. Le revisioni attese impediscono cambiamenti silenziosi durante configurazione; le bozze non cambiano la revisione pubblica. Il recupero dopo login ospite conserva la richiesta originale senza autorizzare il riuso da un altro account. Impegni delle attivazioni liberati solo per annullamenti prima dell'invio, mantenuti dopo invio. Scadenze home/elenco aggiornate con un timer alla prossima transizione server, senza polling o contenuti futuri esposti.

La composizione si risolve prima di applicare il prezzo mostrato della promozione: alternative Menu/Box più economiche restano valide e lo sconto registrato è limitato a quello effettivo. Il riordino conserva la composizione ma azzera riferimenti promozionali già usati. Nessun seed delle tre offerte simulate.

## Verifiche locali

| Controllo | Evidenza |
| --- | --- |
| Test indipendenti mirati | **77 passati**: servizio, HTTP, PostgreSQL, editor admin, client, riordino, variazioni negative e transizioni temporali |
| PostgreSQL | Due pool indipendenti su Postgres 18 in container locale dedicato, database di test: CAS indipendente/stesso campo, recupero dopo riavvio e singolo consumo concorrente |
| Client completo | **597 test, 78 file passati**; lint, typecheck e build produzione passati |
| Admin completo | **489 test, 79 file passati** e build produzione passata; dopo palette/controlli finali **21 test mirati**, lint e typecheck passati |
| Dominio | **158 test, 13 file passati**, lint e typecheck passati |
| Servizio | Lint, typecheck e build passati. Suite generale eseguita; i fallimenti ambientali sono stati rieseguiti con ruolo PostgreSQL di test e Node 24, compreso il benchmark di crescita |
| Architettura | Confini e quattro test del verificatore passati; nessuna regola disabilitata |
| Browser | `pnpm exec playwright test --config playwright.store-promotions.config.ts`: percorso completo passato con API reali del fixture e provider esterni simulati |

Il primo avvio della suite servizio usava un database locale non accessibile; è stato creato un container di test separato, senza modificare quello esistente. Una prima esecuzione generale nel nuovo ambiente ha registrato 1758 pass e 31 fallimenti ambientali (ruolo limitato mancante, Node host 25 e timeout bootstrap del benchmark); i file coinvolti sono stati rieseguiti con ruolo e Node 24 corretti, con tutti i casi superati. Non si sommano questi conteggi come un'unica esecuzione.

Il browser verifica creazione/modifica, upload reale di un'immagine locale, pubblicazione, tre offerte, allineamento e dimensione dei pallini, foto pubblica HTTP 200 con dimensioni naturali non nulle, elenco/dettaglio/configurazione/carrello e prezzo confermato dopo sospensione/reload. Screenshot desktop/mobile ispezionati; corretto il conflitto CSS tra i pallini e i pulsanti generali della pagina.

Artefatti locali ignorati da Git: `tmp/store-promotions-verification/` contiene screenshot e log browser. Nessun `pageerror`; i due 404 sono attribuiti a latest AI nel fixture browser, registrato senza generatore. Start/get/latest AI, namespace, permessi, dati salvati, palette, risultato non promozionale e input malformati sono verificati nei contratti con provider iniettato.

## Limiti dell'evidenza

Nessuna chiamata OpenAI Images reale, addebito Stripe o pubblicazione online eseguita. La generazione di produzione riusa credenziali, deposito e worker esistenti; i test non attestano configurazione o disponibilità dei provider online. La sede/immagine dei test appartiene al fixture e non è contenuto commerciale creato nell'account.

Le modifiche concorrenti a release/schema e automazioni marketing sono escluse dal commit di questa funzionalità; documenti condivisi aggiornati soltanto nelle sezioni proprietarie delle promozioni.
