# Riesame — richiesta recensione Google

## Comportamento e ownership

Incremento del 4 dicembre 2026: dopo completamento reale, domicilio o ritiro, richiesta email alle 10 del giorno locale successivo. Consenso email della sede al completamento e al claim, limite 180 giorni cliente/sede, nessuna retroattività. Nei gruppi il destinatario è l'organizzatore dell'ordine canonico. Configurazione in Marketing inizialmente disattivata; disattivare conserva le pendenti, che mantengono link e identità congelati.

Il checkout service possiede configurazione, prenotazione cliente/sede e invio. Il hook usa la stessa connessione/transazione dell'ordine, senza callback dopo commit. L'ammissione Workflow ha budget tre secondi e un errore annulla ordine e richiesta. Configurazione e consenso hanno gli stessi advisory lock delle rispettive scritture; la singola risorsa cliente/sede serializza richieste e claim. Le chiamate provider sono esterne al claim. SMTP incerto mantiene il blocco e permette soltanto riconciliazione; senza evidenza non si dichiara successo. Il cooldown parte dalla conferma del successo, anche quando questa arriva tramite riconciliazione: in tal caso il limite è conservativo.

Riuso delle tabelle engagement esistenti: nessuna nuova migrazione DDL. Ambienti che non hanno ancora installato marketing devono comunque applicare la migrazione già prevista prima del rilascio. Nessuna migrazione remota è stata eseguita.

## Verifiche locali

| Confine | Esito ed evidenza |
| --- | --- |
| Contratti osservabili automazione | 25 test indipendenti in `services/checkout-api/src/review-request.acceptance.test.ts`: calendario/DST, consenso, isolamento, contesa, copie congelate, cooldown, esito incerto, riavvio e rinvio |
| HTTP e permessi | 20 test indipendenti in `review-request.http.test.ts`: GET/PATCH, autenticazione, autorizzazione, query/body rigorosi, URL, omission/null, replay e conflitti atomici |
| PostgreSQL autorevole | 6 test in `review-request.postgres.test.ts`, schemi isolati su PostgreSQL18 loopback: scritture tra pool, rollback ammissione/ordine, run orfano, richiesta durevole e dispatch concorrente, consenso revocato, completamento reale del rider e gruppo con anticipo partecipante (email al solo host). Una seconda connessione acquisisce il lock cliente mentre il provider è in esecuzione; un secondo dispatcher opera poi mentre il primo attende il provider, senza duplicare l'invio |
| Editor admin | 10 test mirati: expected/value, merge indipendenti, conflitto stesso campo con coda, risposta persa/riconciliazione, invalidazioni, letture tardive, cambio sede, guard uscita, URL e null/disabilitazione |
| Browser → API → dati → UI | Playwright `playwright.customer-marketing.config.ts`: link, attivazione, GET canonico, ricaricamento e disattivazione; provider e repository del fixture simulati. Screenshot dedicato `richiesta-recensione-google.png` nei risultati ignorati |
| Regressioni servizio | Suite completa: 113 file / 1675 test, esclusa la nuova suite PostgreSQL separata. Prima esecuzione: 1674 verdi, benchmark fallito solo perché Node25; il singolo scenario richiedente Node24 è stato rieseguito e superato con `.codex/tools/node24/node.exe` |
| Regressioni admin | Suite completa: 78 file / 477 test; gli ultimi due nuovi scenari dell'editor aggiunti dopo l'avvio sono compresi nella suite mirata 10/10 successiva |
| Contratti condivisi/client/documentazione | 213 test in 18 file nel controllo mirato complessivo, incluse le tre suite server nuove, domain, profilo client e controllo documentazione |
| Controlli statici e build | Typecheck/lint servizio e admin, build Nitro/Workflow e Next admin, typecheck/lint domain, `pnpm architecture:check`: superati. Rimosso un ciclo fra soli tipi durante il riesame |

Il percorso PostgreSQL del rider ha scoperto un difetto preesistente: le selezioni per entità caricano solo alcune raccolte `delivery`, mentre la prima assegnazione presumeva che tutte fossero presenti. `ensureData` inizializza ora separatamente le tre mappe mancanti, preservando i dati caricati. La regressione reale rider è verde; inoltre rieseguiti i 15 test consegne e gli 8 test integrazione operativa, con build backend finale su Node24. La sonda del lock provider precede l'avvio del secondo dispatcher, per distinguere il lock del chiamante dalla legittima transazione concorrente.

Test author separato, basato su REQUIREMENTS e CONTRACT_DESIGN senza lettura dell'implementazione della feature. La prima esecuzione dei test indipendenti era già verde: non si dichiara una fase rossa indipendente che non è stata osservata. Le prime prove PostgreSQL hanno evidenziato errori del setup locale (credenziali, membership e timeout) corretti prima del risultato finale.

## Limiti delle evidenze

Le prove locali non attestano deploy, esecuzione cloud, ricezione fisica SMTP, lettura dell'email o recensioni pubblicate. Restano mittente/credenziali e restrizioni marketing test esistenti; nessun invio remoto o apertura commerciale è autorizzato da queste prove. Il testo fisso non offre incentivi e non filtra il link in funzione del giudizio del cliente.

La latenza ordinaria è tollerata nel minuto delle 10:00; una ripresa successiva riprogramma alle 10 del giorno locale seguente. Un rifiuto certo o provider non disponibile riprogramma; un incerto resta bloccante. I run preesistenti di altre campagne conservano il loro contratto; nessun backfill delle richieste recensione.
