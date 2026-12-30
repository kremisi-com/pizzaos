# Compatibilità delle copie e rilasci documentali

## Accettazione indipendente (rischio critico)

- Due versioni diverse e compatibili scambiano anteprima, copia e verifica
  esito nelle tre direzioni approvate. Il Pilot può aprire la Sandbox.
- Una versione incompatibile per la copia blocca la copia prima di scrivere
  la sede e lascia utilizzabile un ingresso compatibile, e viceversa.
- Nessun aggiornamento modifica destinatari, attori, isolamento, verifica
  delle firme, protezioni da dati cambiati o unicità della copia. Un tentativo
  senza risposta si riconcilia usando la richiesta originale.
- La verifica dello stato non emette inviti e non trasferisce dati di sedi.
  Una risposta obsoleta, non autentica o mancante non equivale a compatibilità.
- Una modifica al solo Markdown documentale supera i normali controlli
  di PR e di coda senza pubblicare servizi o migrare dati. La successiva
  modifica visuale isolata può riusare i deployment effettivi. Una variazione
  mista o non riconosciuta conserva le verifiche di rilascio ordinarie.

## Contratti

L'API di onboarding verifica distintamente `pizzaos-copy-1` (comando,
manifesto, callback, immagini e ricevuta) e `pizzaos-sandbox-access-1`
(invito). La revisione locale resta vincolata al deployment. Quelle remote
sono metadati firmati. Ogni modifica incompatibile al formato o alla semantica
richiede una nuova versione del relativo protocollo prima della pubblicazione.
Il ricevitore accetta soltanto la propria versione dichiarata, senza tentare
una conversione che possa perdere dati. Nessuna modifica al contratto pubblico
di selezione gruppi e verifica di esito.

Una richiesta interna firmata `pizzaos-peer-probe-1` identifica origine,
destinazione, revisione, istante e nonce. La risposta firmata corrisponde a
quella richiesta. Restituisce la revisione e le versioni supportate, con
verifica separata della tratta Sandbox → Produzione. L'esito riguarda i
protocolli, non sostituisce la verifica locale dell'attore a ogni operazione.
Restano vincolanti la transazione di destinazione con ricevuta, la rilettura
della sorgente e i controlli di validità temporale.

## Rollout e recupero

La precedente versione riconosce i comandi v1 ma richiede la stessa revisione
come destinataria. Aggiornare appena possibile prima Produzione privata, poi
Sandbox. Durante una transizione o un ripristino, un vecchio destinatario
rifiuta revisioni discordanti e la verifica non disponibile resta esplicita.
Non falsificare la revisione. Mantenere tutte le verifiche online separate
dall'esito dei test di contratto.

Il classificatore letto dalla base verifica il diff Git completo del push.
Se soltanto documentale, con predecessore verificato, registra il salto
della pubblicazione. Il successivo rilascio recupera il registro dell'ultima
pubblicazione reale controllando i job di ogni run intermedio. I deployment
e le revisioni riusate vengono verificati sui progetti e sugli alias attivi.

## Ingestione del registro Pilot

L'evento di conclusione del Pilot e il recupero manuale usano lo stesso
contratto. Solo il job release riuscito sul ramo main del repository,
con artefatto finale verificato per quel tentativo, produce una richiesta
autenticata al servizio Pilot. Un aggiornamento documentale, una PR, una
provenienza estranea o un tentativo incongruente non autorizzano l'invio.
Il codice eseguito proviene dal checkout attendibile della pipeline. Il
registro e i sorgenti della versione selezionata vengono letti come dati.
Le revisioni e gli ID riusati sono distinti dai componenti appena installati.

La scrittura atomica è di checkout-api per ID di run. Un tentativo
successivo può sostituire solo una revisione identica con evidenza
verificata nuovamente. Un esito incerto
richiede riconciliazione della stessa run con lo stesso manifesto, senza
ripetere la pubblicazione. Provare origine, tentativo, job, cronologia Git,
registro incompleto, componente riusato con ID discordante, risposta HTTP
negativa, credenziale assente e destinazione fissa senza redirect.

## Evidenze locali

Riprodotti tre rifiuti con revisioni diverse prima della correzione.
Sul contratto aggiornato Node 24 ha superato i 125 casi in
`change-scope`, `pilot-history`, `verified-run`, `pilot-release`,
`pilot-online` e `release-registry`. Vitest ha superato i 23 casi di
`copy-runtime`, `copy-compatibility` e `demo-transfer-adapter.postgres`
con PostgreSQL locale. Coperti anche un campo firmato che andrebbe perduto,
la ricevuta concorrente, la verifica del collegamento senza inviti e
la riconciliazione post-commit della sola Sandbox. La pubblicazione e le
verifiche dei provider richiedono le prove separate del rilascio integrato.
