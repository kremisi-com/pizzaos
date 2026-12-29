import type { AgentReport, TaskDelegation } from "@pizzaos/domain";

type Task = AgentReport["tasks"][number];
interface Entry {
  title: string;
  priority?: Task["priority"];
  criterion?: string;
  dependencies?: string;
  delegation: TaskDelegation;
}

// Solo i perimetri verificati possono concedere lavoro. Il foglio non sceglie
// la modalità di esecuzione e un ID riutilizzato non eredita la delega.
const catalog: Record<string, Entry> = {
  T004: {
    title: "Configurare Meta WhatsApp e Twilio SMS nel test",
    delegation: { kind: "human", human: "Configura credenziali, numeri autorizzati, template e limiti di spesa." },
  },
  T005: {
    title: "Collaudare telefono fino all'ordine",
    criterion: "Codici ricevuti, scadenze/cooldown verificati; nuovo telefono salvato solo con prova valida; checkout accessibile.", dependencies: "T002,T003,T004",
    delegation: { kind: "mixed", human: "Ricevi i codici e prova il salvataggio del numero e il checkout sul dispositivo.", criterion: "Verifica in locale i test della scadenza del codice e dell’attesa fra richieste. Indica i casi coperti e quelli mancanti, senza invii." },
  },
  T006: {
    title: "Preparare sede, menu e accessi del pilota",
    delegation: { kind: "human", human: "Approva menu, prezzi, allergeni, scorte, capacità e sottodominio. Abilita operatori e rider." },
  },
  T007: {
    title: "Provare login, indirizzo e isolamento sedi",
    criterion: "Google/magic link, GPS/autocompletamento, sessioni e permessi verificati su candidata e dispositivi previsti.", dependencies: "T002,T005,T006",
    delegation: { kind: "mixed", human: "Prova gli accessi, il GPS e i permessi sui dispositivi previsti.", criterion: "Verifica in locale i test dell’autocompletamento degli indirizzi e del recupero dopo il rifiuto della posizione. Documenta i risultati." },
  },
  T008: {
    title: "Provare ordine individuale e recuperi economici",
    delegation: { kind: "human", human: "Esegui le prove di pagamento, recupero e rimborso previste per la candidata." },
  },
  T009: {
    title: "Provare ordine di gruppo su dispositivi distinti",
    criterion: "QR/inviti, contributi simultanei, anticipo, saldo, uscita, recupero e rimborsi corretti su dispositivi fisici.", dependencies: "T008",
    delegation: { kind: "mixed", human: "Completa la prova su dispositivi fisici, inclusi contributi, saldo e rimborsi.", criterion: "Verifica in locale i test sulla sincronizzazione del carrello di gruppo durante modifiche simultanee. Riporta i risultati senza effettuare pagamenti." },
  },
  T010: {
    title: "Provare preparazione, ritiro e consegna",
    criterion: "Cliente, operatore e rider completano ritiro/consegna, problemi e nuovo tentativo; importi e scorte coerenti.", dependencies: "T008",
    delegation: { kind: "mixed", human: "Concorda la prova con cliente, operatore e rider e verifica gli esiti sul pilota.", criterion: "Verifica con i test locali il passaggio da preparazione a ritiro e consegna e la gestione dei tentativi falliti. Documenta i casi coperti." },
  },
  T011: {
    title: "Provare conflitti e interruzioni",
    criterion: "Ultimo slot/scorta, prezzi cambiati, rete persa, ricarica e modifiche concorrenti non duplicano ordini né perdono bozze.", dependencies: "T008,T009,T010",
    delegation: { kind: "mixed", human: "Verifica sul pilota la perdita di rete e il recupero su dispositivi distinti.", criterion: "Esegui i test locali su bozze, ricarica e modifiche concorrenti. Riporta gli esiti dei controlli contro la duplicazione degli ordini." },
  },
  T012: {
    title: "Verificare email operative e Web Push della candidata",
    delegation: { kind: "human", human: "Verifica mittenti, destinatari di prova, chiavi e configurazione degli ambienti." },
  },
  T013: {
    title: "Verificare recapito email e push a pagina chiusa",
    criterion: "Email ricevute; push su Android e iPhone dalla Home; rifiuto permesso e logout gestiti.", dependencies: "T010,T012",
    delegation: { kind: "mixed", human: "Conferma la ricezione delle email e delle notifiche su Android e iPhone.", criterion: "Verifica i test locali su rifiuto del permesso e logout. Riporta la copertura senza inviare notifiche." },
  },
  T014: {
    title: "Provare job con browser chiusi e Realtime prolungato",
    criterion: "Job e riconciliazioni avanzano; nuova sessione prolungata misura errori, ritardi e consumi della candidata.", dependencies: "T009,T011,T013",
    delegation: { kind: "mixed", human: "Osserva la sessione prolungata sulla candidata e registra ritardi e consumi.", criterion: "Verifica in locale i test di riconnessione e di recupero degli aggiornamenti dopo la chiusura del browser. Documenta i risultati." },
  },
  T015: {
    title: "Simulare una serata e registrare i difetti",
    criterion: "Scenari concordati conclusi, difetti bloccanti corretti e ricollaudati, evidenze per versione conservate.\nConfrontare fasce fisse e dinamiche con gli stessi scenari e clienti simulati. Superare il 100% dei casi fondamentali e dei recuperi di rete e almeno il 95% degli opzionali. Criteri completi nella nota.", dependencies: "T005–T014",
    delegation: { kind: "mixed", human: "Conduci la simulazione e valida i risultati della serata sulla candidata.", criterion: "Confronta i test locali di fasce fisse e dinamiche sugli stessi scenari simulati. Riporta i risultati e i casi ancora da verificare." },
  },
  T016: {
    title: "Chiudere obblighi privacy, operativi e fiscali", priority: "P0", dependencies: "T001",
    criterion: "Responsabilità, informative/condizioni, consensi, gestione richieste e obblighi della pizzeria definiti con competenze appropriate.\nPer il pilota valgono le 26 decisioni approvate, incluso il recesso online per card e abbonamenti. Restano da documentare le conferme effettive della sede e dei fornitori.",
    delegation: {
      kind: "mixed",
      criterion: "Verifica sui documenti e sui test locali la copertura delle 26 decisioni, incluso il recesso online per card e abbonamenti. Elenca prove disponibili e lacune su accordi, fornitori, trasferimenti, rischi, procedure e fiscalità. Nessuna attestazione per la sede.",
      human: "Acquisire accettazione del titolare, visura, istruzioni della sede e riscontri effettivi su fornitori, rischi, fiscalità e operatività.",
    },
  },
  T017: {
    title: "Definire conservazione e recuperabilità dei dati", priority: "P0", dependencies: "T016",
    criterion: "Tempi per dati/storico/log, perdita dati e tempi di recupero accettabili approvati.\nParte umana confermata da Andrea. Perdita massima di 15 minuti, ripristino entro 2 ore e riconciliazione obbligatoria degli ordini pagati.",
    delegation: {
      kind: "mixed", preparationOnly: true,
      criterion: "Confronta le prove locali su dati sintetici con perdita massima di 15 minuti e ripristino entro 2 ore. Verifica la riconciliazione degli ordini pagati e la gestione delle revoche dopo la copia. Riporta tempi, costi stimabili e lacune senza accedere a sistemi reali.",
      human: "Parte umana confermata da Andrea. La chiusura dipende da T016.",
    },
  },
  T021: {
    title: "Preparare monitoraggio, alert e presidio",
    delegation: { kind: "human", human: "Scegli referente, canale, soglie e accessi ai log. Imposta i controlli di consumo." },
  },
  T022: {
    title: "Provare alert e gestione incidente",
    delegation: { kind: "human", human: "Concorda l’esercitazione con il referente e verifica la ricezione dell’avviso." },
  },
  T023: {
    title: "Definire assistenza e procedure economiche",
    delegation: { kind: "human", human: "Definisci contatti, responsabilità operative e procedure economiche." },
  },
  T024: {
    title: "Preparare produzione separata",
    delegation: { kind: "human", human: "Prepara gli ambienti separati e verifica la configurazione di produzione." },
  },
  T025: {
    title: "Configurare Stripe live e Connect della pizzeria",
    delegation: { kind: "human", human: "Configura conto, webhook e versamenti nell’ambiente operativo." },
  },
  T026: {
    title: "Collaudare incasso e rimborso nell'ambiente operativo",
    delegation: { kind: "human", human: "Verifica incassi, rimborsi e riconciliazione con il provider." },
  },
  T027: {
    title: "Verificare accessi e notifiche della produzione",
    delegation: { kind: "human", human: "Verifica accessi e notifiche nell’ambiente di produzione." },
  },
  T028: {
    title: "Avviare pilota controllato e riesaminare esiti",
    delegation: { kind: "human", human: "Concorda l’apertura con il gestore e valuta gli esiti delle settimane di prova." },
  },
  T029: {
    title: "Collaudare crudo/cotto e preparazione ingredienti",
    criterion: "Vendita, consumi e suggerimenti corretti nella versione online, inclusi Menu/Box e modifiche concorrenti.", dependencies: "T015",
    delegation: { kind: "mixed", human: "Conferma le prove sulla versione online.", criterion: "Verifica i test locali di ingredienti, consumi e modifiche concorrenti per Menu e Box. Documenta i risultati." },
  },
  T030: {
    title: "Collaudare GPS, arrivo stimato e percorso suggerito",
    criterion: "Maps/GPS su dispositivi fisici, permessi negati e recupero verificati; promesse coerenti col percorso disponibile.", dependencies: "T010",
    delegation: { kind: "mixed", human: "Prova GPS, permessi e percorso su dispositivi fisici.", criterion: "Verifica i test locali del recupero dopo il rifiuto della posizione e della coerenza delle stime con il percorso. Documenta gli esiti." },
  },
  T031: {
    title: "Collaudare mance dopo consegna e liquidazioni",
    delegation: { kind: "human", human: "Verifica conto destinatario, rimborsi e liquidazioni." },
  },
  T032: {
    title: "Collaudare notifiche nell'interfaccia",
    criterion: "Eventi ordine, aggiornamenti remoti e recupero dopo riconnessione mostrati senza duplicati.", dependencies: "T013,T014",
    delegation: { kind: "agent", readOnly: true },
  },
  T033: {
    title: "Collaudare abbonamenti e card della pizzeria",
    delegation: { kind: "human", human: "Conferma acquisti, rinnovi e rimborsi con il provider." },
  },
  T034: {
    title: "Collaudare promozioni pubblicate e contenuti stagionali",
    criterion: "Bozza/pubblicazione, attivazioni personali, condizioni e checkout senza interruzioni verificati online.", dependencies: "T015",
    delegation: { kind: "mixed", human: "Conferma le prove di pubblicazione e checkout online.", criterion: "Verifica in locale i test di bozza, pubblicazione simulata e condizioni delle promozioni. Documenta i casi coperti." },
  },
  T035: {
    title: "Collaudare campagne e automazioni marketing",
    delegation: { kind: "human", human: "Verifica consensi, destinatari e recapiti delle campagne." },
  },
  T036: {
    title: "Collaudare Blacklist e Goldenlist",
    criterion: "Vincoli carta e visibilità prodotti beta verificati tra account e sedi, anche da API.", dependencies: "T015",
    delegation: { kind: "mixed", human: "Conferma i vincoli tra account e sedi sul pilota.", criterion: "Verifica i test locali di visibilità dei prodotti beta e dei vincoli della carta con dati simulati. Riporta i risultati." },
  },
  T037: {
    title: "Collaudare foto AI e conteggio consumi",
    criterion: "Catalogo/promozioni, errori, recupero, applicazione esplicita e consumi sede/piattaforma verificati.", dependencies: "T034",
    delegation: { kind: "mixed", human: "Conferma l’applicazione delle foto e i consumi effettivi.", criterion: "Verifica i test locali del recupero dopo errori e dell’applicazione esplicita delle immagini con risposte simulate. Riporta gli esiti." },
  },
  T038: {
    title: "Ricollegare MCP e selezionare la sede",
    delegation: { kind: "human", human: "Autorizza il collegamento e seleziona la sede corretta." },
  },
  T039: {
    title: "Collaudare gestione AI e ordine iniziato con Dot",
    delegation: { kind: "human", human: "Conferma il collegamento alla sede e prova il percorso finale sul client." },
  },
  T040: {
    title: "Sviluppare priorità operative configurabili",
    delegation: { kind: "human", human: "Approva le regole e le precedenze operative." },
  },
  T041: {
    title: "Sviluppare smistamento e lavorazione per reparto",
    criterion: "Instradamento cucina/bar/forno e avanzamento indipendente persistenti, coerenti con l'ordine.", dependencies: "T040",
    delegation: { kind: "agent", readOnly: false },
  },
  T042: {
    title: "Sviluppare stime e avanzamento per reparto",
    delegation: { kind: "human", human: "Definisci tempi e transizioni per ogni reparto." },
  },
  T043: {
    title: "Sviluppare gestione del carico serale",
    delegation: { kind: "human", human: "Definisci il comportamento a saturazione rispetto al calendario attuale." },
  },
  T044: {
    title: "Sviluppare assegnazione automatica rider",
    delegation: { kind: "human", human: "Approva i criteri di assegnazione e gestione delle indisponibilità." },
  },
  T045: {
    title: "Sviluppare pricing dinamico",
    delegation: { kind: "human", human: "Approva regole e limiti dei prezzi dinamici." },
  },
  T046: {
    title: "Sviluppare prodotti più cliccati",
    delegation: { kind: "human", human: "Definisci metriche e condizioni di consenso per la raccolta." },
  },
  T047: {
    title: "Sviluppare feedback interno per recensioni",
    delegation: { kind: "human", human: "Definisci la raccolta e la gestione del feedback." },
  },
  T048: {
    title: "Sviluppare foto delle nuove scorte",
    delegation: { kind: "human", human: "Definisci acquisizione, associazione allo stock e conservazione delle foto." },
  },
  T049: {
    title: "Sviluppare box avanzi e offerte last minute",
    delegation: { kind: "human", human: "Approva le differenze su disponibilità, prezzi e orari." },
  },
  T050: {
    title: "Introdurre paginazione server e archiviazione",
    delegation: { kind: "human", human: "Approva la politica di archiviazione dei dati economici." },
  },
  T051: {
    title: "Misurare capacità e costo per più pizzerie",
    criterion: "Misurare carico/volumi previsti, errori e costo; limiti sostenibili documentati senza promessa di illimitato.", dependencies: "T050,T028",
    delegation: { kind: "mixed", human: "Conferma i volumi previsti e i limiti di costo sostenibili.", criterion: "Verifica i benchmark locali disponibili per più sedi con dati sintetici. Riporta volumi, errori e tempi senza avviare servizi a pagamento." },
  },
  T052: {
    title: "Approvare offerta, piani e quote commerciali", priority: "P1", dependencies: "T028,T051",
    criterion: "Prezzi, feature, quote AI/email, extra, rinnovi e recesso approvati; nessun prezzo proposto trattato come definitivo.\nParte umana confermata da Andrea. Essential / Grow / Complete al mese, rispettivamente 50 / 200 / 500 verifiche telefoniche riuscite, 500 / 2.500 / 10.000 email marketing e 5 / 20 / 50 foto AI. Extra solo su acquisto manuale, senza addebiti automatici.",
    delegation: {
      kind: "mixed", preparationOnly: true,
      criterion: "Valuta con dati locali costi e sostenibilità di Essential, Grow e Complete. Quote mensili rispettive di 50 / 200 / 500 verifiche telefoniche riuscite, 500 / 2.500 / 10.000 email marketing e 5 / 20 / 50 foto AI. Stima gli extra solo su acquisto manuale, senza addebiti automatici. Distingui ipotesi e prezzi approvati.",
      human: "Parte umana confermata da Andrea. La chiusura dipende da T028 e T051.",
    },
  },
  T054: {
    title: "Collaudare onboarding, canoni e gestione abbonamento",
    delegation: { kind: "human", human: "Concorda la prova con la pizzeria esterna e verifica il canone in produzione." },
  },
  T055: {
    title: "Definire emissione fiscale del canone PizzaOS", priority: "P1", dependencies: "T016,T052",
    criterion: "Obblighi e processo definiti; provider o procedura approvati prima di vendere i canoni.\nParte umana confermata da Andrea. Fatturazione manuale iniziale dei canoni PizzaOS tramite il gestionale in uso presso Kremisi, separata dalla cassa della pizzeria.",
    delegation: {
      kind: "mixed", preparationOnly: true,
      criterion: "Prepara nella relazione la procedura di fatturazione manuale dei canoni PizzaOS tramite il gestionale di Kremisi. Separa la cassa della pizzeria. Usa esempi fittizi, senza accessi al gestionale, emissioni o invii.",
      human: "Parte umana confermata da Andrea. La chiusura dipende da T016 e T052.",
    },
  },
  T056: {
    title: "Integrare fatturazione PizzaOS approvata",
    delegation: { kind: "human", human: "Approva il processo fiscale e verifica emissione e invio." },
  },
  T057: {
    title: "Preparare assistenza ripetibile e onboarding guidato",
    delegation: { kind: "human", human: "Conferma il canale di assistenza e i livelli di servizio." },
  },
  T058: {
    title: "Aggiornare landing e dettaglio delle funzionalità",
    delegation: { kind: "human", human: "Conferma prezzi, condizioni commerciali e contenuti da pubblicare." },
  },
  T059: {
    title: "Collaudare il percorso commerciale completo",
    delegation: { kind: "human", human: "Conferma il percorso commerciale, i pagamenti e l’apertura finale." },
  },
  T077: {
    title: "Collaudo della coerenza funzionale dei piani commerciali",
    criterion: "Per ogni piano sono accessibili solo le funzioni incluse, anche via URL, API e MCP. I flussi inclusi funzionano senza i moduli esclusi. Verificare quote, upgrade, downgrade, conservazione dei dati e regressioni a ogni rilascio.", dependencies: "T052,T053",
    delegation: { kind: "mixed", human: "Conferma i piani e le verifiche di accesso sulla versione pubblicata.", criterion: "Verifica i test locali dei flussi inclusi, delle quote e dei cambi di piano con dati simulati. Documenta le regressioni." },
  },
};

export function delegationFor(task: Task): TaskDelegation {
  const entry = catalog[task.id];
  if (entry?.title === task.title && (!entry.priority || (entry.priority === task.priority && task.status === "In corso"))) {
    if (entry.delegation.kind === "human") return entry.delegation;
    if (entry.criterion === task.criterion && entry.dependencies === task.dependencies) return entry.delegation;
  }
  return { kind: "human", human: "Verifica i requisiti e le decisioni richieste per questo incarico." };
}
