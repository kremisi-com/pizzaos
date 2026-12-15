# Onboarding manuale nel Profilo

## REQUIREMENTS

Rischio standard. F26, orientamento nell’Admin della sede già assegnata. L’operatore apre **Onboarding** solo con un clic nel Profilo. Nessun avvio a registrazione, accesso, cambio sede, rientro, ricaricamento o parametro URL. Nessuna modifica alla demo, alla creazione, alla pubblicazione o alla disponibilità commerciale.

1. Verificare nel Profilo contatti e sede, orari di apertura e zone.
2. Nelle Regole guidare la configurazione di cucina, capacità, smistamento, rider e mezzi. Includere la pianificazione della sede con fasce normale e flessibile, intervallo, sconto, preparazione, margine, capienza, soste, limite dalla sfornata e consegne per giro, turni settimanali e sostituzioni per data.
3. Apertura, navigazione e chiusura non scrivono dati e non attivano il motore. Riapertura libera. Conservare il lavoro di chi sta modificando il Profilo e proteggere le bozze delle Regole.

## CONTRACT_DESIGN

La guida riceve dalla composizione i due editor esistenti della stessa sede. Non introduce API, storage, mutazioni, stato di completamento o permessi. L’unico nuovo stato è il passo locale. Senza una sede accessibile e caricata il percorso non è disponibile. Chiusura e cambio contesto non trasferiscono la guida a un altro editor.

Restano validi i contratti di [Profilo](../../product-definition/flows/store-configuration.md) e [Regole](../../product-definition/flows/operations-and-delivery.md). L’operatore modifica i dati nei rispettivi form. Profilo mantiene l’autosalvataggio revisionato e la conferma indirizzo. Regole mantiene la patch esplicita, atomica per sede con valori attesi sui campi modificati, controlli del servizio, conflitto e rilettura dopo esito incerto. Nessuna assegnazione implicita a planning.enabled, week o exceptions.

## INTERNAL_DESIGN

Admin compone una guida nel Profilo operativo. Il form del Profilo rimane montato. Il passaggio alle Regole riusa la composizione operativa e il suo editor, inclusa la sezione PlanningFields del ramo di pianificazione. La sede e le invalidazioni provengono dalla shell. Nessuna nuova connessione o coda. Usare le etichette delle sezioni e delle azioni esistenti.

## Accettazione

- Aprire il Profilo anche con parametri arbitrari e verificare che la guida resti chiusa, senza richieste alle Regole. Un clic esplicito apre la guida. Tastiera, ritorno e chiusura conservano un focus utile.
- Un indirizzo da confermare e una bozza delle Regole restano disponibili senza riscritture. Annullando un’uscita si ritrova la bozza. A cambio sede non riappare il passo precedente.
- Accesso alle Regole nella sede corrente, errore recuperabile e salvataggio esplicito. Verificare in browser con servizio isolato. Distinguere la prova dei campi di pianificazione sulla versione integrata.

## Riesame e verifiche locali

La revisione indipendente ha riprodotto due problemi. I frammenti URL inserivano nella cronologia una destinazione priva dell’indice usato dalla protezione delle bozze. Le scorciatoie ora spostano focus e scorrimento senza navigare. Il risultato del salvataggio in cima al form poteva restare fuori schermo. L’editor incorporato usa le notifiche della composizione. Riesame positivo delle due correzioni.

I test della guida coprono anche l’uscita dalle Regole mentre il Profilo conserva una modifica, il mancato trasferimento di una risposta tardiva al cambio sede, il conflitto e la risposta persa. La suite Chromium controlla la navigazione da tastiera, l’URL, il salvataggio esplicito e la riapertura. Il controllo della larghezza del pulsante di avanzamento a 390, 1024 e 1440 pixel protegge dalla larghezza minima del calendario.

Prima dell’integrazione, `pnpm e2e:pilot` è riuscito con 7 scenari individuali e 2 scenari delle estensioni, senza esclusioni o retry. Due avvii non avevano trovato libere le porte della suite. Servizio locale e identità simulate. Nessuna prova su sedi reali o in ambiente online.

Sul ramo della guida sono riusciti lint, typecheck, build e 638 test Admin, oltre al controllo di architettura. Nella verifica preliminare con i sorgenti di pianificazione del ramo parallelo sono passate 6 prove Chromium. A 390 pixel la modifica delle fasce, dei limiti e dei pizzaioli di un lunedì e di una singola data produce una sola patch esplicita, conserva i valori alla riapertura e lascia disattivata la pianificazione.

## Integrazione della pianificazione

Il commit `bdf80792` porta [le regole della sede](../../product-definition/flows/store-configuration.md#regole-di-pianificazione) nell’editor condiviso. Il collegamento dal calendario conserva la destinazione ordinaria a guida chiusa. A guida aperta presenta il secondo passo mantenendo la bozza del Profilo. Il riesame indipendente dell’integrazione non ha segnalato blocchi.

La suite `playwright.operational-board.config.ts` ha superato i 6 scenari anche sulla versione integrata. La prova a 390 pixel parte da una sede locale ripristinata, attraversa il calendario e verifica i dieci parametri, la settimana e la singola data dopo la riapertura. Il test di componente dei turni modifica separatamente l’orario ricorrente e la serata, mantenendo l’abilitazione preesistente fuori dalla patch e la bozza disponibile dopo un rifiuto.

Sulla versione integrata sono riusciti anche typecheck, lint e build Admin, i controlli di architettura e copertura MCP e i 9 scenari di `pnpm e2e:pilot`. Nella prima esecuzione parallela è fallito un test del catalogo sull’impasto consigliato. Senza modifiche al codice sono poi passati i 14 test del file isolato e tutti i 640 test Admin con tre processi, inclusi gli 8 della guida. Verifiche locali con dati simulati.
