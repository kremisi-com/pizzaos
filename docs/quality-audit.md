# Inventario tecnico riproducibile

Dalla radice con Git e le dipendenze del lockfile installate, eseguire `node scripts/quality-audit.mjs 47b7fad1`. Senza argomento si analizza HEAD. Lo script legge gli oggetti Git del commit, esclude le modifiche locali e restituisce JSON su stdout senza scrivere file. Ogni occorrenza riporta percorso, riga iniziale e frequenza di modifica del file secondo `git log -80 --name-only`. Per confrontare i dati verificare SHA, versione TypeScript e `historyDepth` (80 con storia completa). I rinomini non vengono seguiti.

## Baseline su 47b7fad1

TypeScript 5.9.3, 914 file e 13.687 funzioni con corpo. Perimetro TS e TSX sotto apps, packages e services, inclusi i mock. Esclusi file di dichiarazioni, configurazioni `.config.ts`, suffissi test/spec e cartelle test, tests, __tests__ e benchmarks.

| Campo JSON | Risultato | Cosa misura |
|---|---:|---|
| `complex` | 306 | Funzioni con indice almeno 20. Si parte da 1 e si aggiunge 1 per if, case, ternario, catch, ciclo e operatore logico binario AND, OR o nullish. Funzioni annidate separate, condizioni JSX incluse. |
| `duplicateBodies` | 6 | Gruppi di corpi di funzione a blocco uguali dopo stampa TypeScript senza commenti, con almeno quattro istruzioni dirette. |
| `duplicateShapes` | 9 | Gruppi di interfacce e tipi letterali con almeno quattro membri dichiarati uguali e nello stesso ordine. Esclusa l'ereditarietà. |
| `doubleCasts` | 34 | Asserzioni consecutive con `as`. |
| `emptyCatches` | 69 | Blocchi catch senza istruzioni, anche se commentati. |
| `featureImports` | 170 | Dichiarazioni statiche import/export tra feature di app, inclusi tipi, con percorsi relativi o alias `@/`. |

Le soglie di complessità restano esplorative. Per i due vincoli CI vedere il confronto incrementale sotto. I gruppi non rilevano copie parziali o con nomi diversi. Il conteggio sintattico non verifica equivalenza semantica, visibilità pubblica o necessità di un recupero. Un collegamento a un contratto pubblico o un errore ignorato intenzionalmente può essere corretto. Per i confini usare anche `pnpm architecture:check`.

## Ordine di verifica proposto

| Priorità e responsabile | Evidenza sul commit | Prima di intervenire |
|---|---|---|
| Alta · servizio checkout | `entity-ordering-storage/materialize.ts:29` ha indice 305 e 5 modifiche. A riga 403 il carrello passa per `unknown` prima della lettura delle promozioni. | Provare che la selezione delle entità conserva le attivazioni, anche con campi opzionali o carrelli di gruppo. |
| Alta · client ordini | `persistent-group-screen.tsx:185` e `individual-ordering-screen.tsx:105` hanno indici 347 e 262, rispettivamente 5 e 7 modifiche. | Distinguere rendering da logica. Fissare prove su risposte tardive, errori del preventivo e ripresa senza reinvio. |
| Alta · servizio checkout | `ordering-service.ts:1422`, indice 29, file toccato 16 volte. | Verificare che un secondo tentativo con la stessa chiave non crei un nuovo ordine o addebito. |
| Media · admin onboarding | `restaurant-onboarding/platform.tsx:402,622`, indice 65 per entrambe, file toccato 19 volte. | Mappare responsabilità per sezione e coprire isolamento di ambiente e sede. |
| Media · admin catalogo | `operational-catalog.tsx:91,97` ripete la rimozione della bozza confermata da due stati. | Conservare gli aggiornamenti successivi e indipendenti in entrambi gli stati. |
| Media · dominio promozioni | Struttura di `packages/domain/src/store-promotions.ts:73` ripetuta nel client e in due punti del servizio. | Confrontare il contratto pubblico con le esigenze delle tre rappresentazioni prima di condividere tipi. |

Prima di classificare un candidato come difetto, confermare il comportamento con il proprietario del modulo e le sue prove. La priorità combina impatto sul percorso, frequenza di modifica e complessità. Questo inventario non autorizza cambiamenti applicativi.

## Riscontri complementari

Su 47b7fad1 con dipendenze installate, dalla radice eseguire:

```sh
pnpm dlx knip@5.85.0 --no-progress --reporter json
pnpm exec eslint "apps/*/src/**/*.{ts,tsx}" "packages/*/src/**/*.{ts,tsx}" "services/*/src/**/*.ts" --no-ignore --no-eslintrc --parser @typescript-eslint/parser --rule "no-unreachable:error"
node scripts/check-architecture.mjs --review-features
```

- ESLint ha esaminato 1.303 file, inclusi test, senza segnalare istruzioni irraggiungibili con questa regola.
- Knip ha indicato 163 file, 67 esportazioni, 150 tipi, 2 dipendenze e 22 dipendenze di sviluppo potenzialmente inutilizzati. Ha anche segnalato 16 dipendenze non dichiarate, un binario, un riferimento irrisolto e due duplicazioni. Prima di rimuovere qualsiasi elemento verificare i punti di ingresso dei comandi e dei workflow. Tra i falsi positivi figurano configurazioni Playwright selezionate dinamicamente da scripts/e2e-operational.mjs. Nel servizio verificare in particolare @fastify/cors e rollup, presenti nei manifest senza import diretti rilevati. Priorità media per il proprietario del servizio, con prova della build e dell'avvio in ambiente isolato.
- Con il nuovo controllo architetturale, 43 riferimenti tra feature puntano oltre l'ingresso principale. È una selezione consultiva distinta dalle 170 dichiarazioni statiche sopra. Include import dinamici letterali e deduplica i percorsi per file. Verificare le API pubbliche di ciascuna feature prima di intervenire. Il controllo si basa su percorsi letterali e sui formati di export dei manifest correnti.

## Confronto incrementale

Eseguire `node --test scripts/check-quality.test.mjs` e `node scripts/check-quality.mjs e936d9de HEAD` dopo il commit. Per una nuova modifica sostituire la prima revisione con la base del ramo. Il workflow API confronta i due alberi con lo stesso parser. Blocca un nuovo doppio cast o una copia aggiuntiva di un corpo identico di almeno quattro istruzioni. Confronta le frequenze delle impronte del codice stampato da TypeScript senza commenti. Eliminare una forma diversa non compensa un'aggiunta. Spostare la stessa forma a parità di quantità è ammesso. La posizione indicata per un duplicato è un esempio del gruppo e può appartenere al codice preesistente.

Catch vuoti, strutture di tipi uguali e funzioni con indice ≥ 20 restano segnali da esaminare. Il conteggio delle copie esclude il primo elemento di ciascun gruppo. Per interpretare i dati conservare il JSON delle due revisioni e distinguere i conteggi delle copie da quelli dei gruppi.

## Esito del refactoring rispetto a e936d9de

Sorgenti misurate su 22f5a4da con lo stesso TypeScript 5.9.3. Per riprodurre il risultato dopo lo squash usare il commit di integrazione che contiene queste sorgenti.

| Indicatore | Base | Dopo |
| --- | ---: | ---: |
| File analizzati | 917 | 936 |
| Funzioni con corpo | 13.707 | 13.738 |
| Funzioni con indice ≥ 20 | 306 | 312 |
| Funzioni con indice ≥ 100 | 10 | 8 |
| Doppi cast | 26 | 7 |
| Catch senza istruzioni | 60 | 58 |
| Copie di corpi | 3 | 2 |
| Copie di strutture di tipi | 11 | 4 |

La suddivisione di validazione pizza e selezione delle risorse produce più funzioni sopra 19. Il massimo in `resources.ts` scende da 161 a 55. La materializzazione passa da 305 a 272, la schermata individuale da 262 a 245. La schermata del gruppo resta a 347. L'estrazione delle letture ne separa il ciclo asincrono, ma restano numerose condizioni nel componente.

Il conteggio per proprietario cambia solo in checkout-api (159 → 165). Restano admin 68, client 66, domain 7, landing 5 e realtime 1. Per ripetere la classificazione dell'intero array `complex` applicare nell'ordine queste regole.

1. Prima esaminare i percorsi contenenti checkout-api, group-order, individual-ordering, checkout, cart o promotions (206 → 212). Su carrello e pagamento conservare prove di concorrenza e ripetizione delle richieste. Nello storage verificare la selezione delle risorse dentro la transazione.
2. Tra i restanti dare precedenza a indice ≥ 50 o almeno quattro modifiche negli ultimi 80 commit (21 → 21). Controllare calendario, configurazione e proiezioni con esempi di input prima delle estrazioni.
3. Per gli altri intervenire con il prossimo cambiamento del modulo (79 → 79). Il segnale da solo non giustifica un nuovo livello di astrazione.

### Eccezioni e limiti

- Le due coppie di corpi riguardano accesso admin/client e presentazione di magazzino/menu. Le superfici mantengono cicli di vita distinti. I tipi residui appartengono a sezioni della landing, contratti carrello/MCP, modelli e fixture, conversione e persistenza. La stessa forma non stabilisce un proprietario condiviso.
- I sette doppi cast restano in cinque punti di lettura o manutenzione dei dati persistiti e due adattamenti HTTP MCP. Per rimuoverli servono prove sui dati storici e sulle interfacce di trasporto. Nei catch vuoti distinguere recuperi facoltativi da errori che richiedono un esito visibile. I test del gruppo verificano sia il guasto superato sia quello corrente.
- Knip 5.85.0 segnala 164 file nella base. Comprendono 38 configurazioni, 72 test e fixture, 35 evidenze, 14 ingressi API, quattro script e il worker delle notifiche. Verificare sempre i riferimenti indiretti. Nel pacchetto testing è stato rimosso jest-dom, già dichiarato da admin. jsdom serve all'ambiente Vitest. Le configurazioni dei workspace, gli strumenti di build e le dipendenze E2E richiedono una verifica sui comandi che li caricano.

Per le verifiche di prodotto vedere la [checklist di collaudo](testing/refactor-close.md).

A parità di versione Knip, dopo l'intervento restano 164 file segnalati, 42 export (da 44), 151 tipi, 21 dipendenze di sviluppo (da 22) e zero export duplicati (da due). Il nuovo helper dei server è caricato dalle configurazioni Playwright. Il controllo dei confini passa, con 43 riferimenti consultivi tra feature da valutare separatamente.
