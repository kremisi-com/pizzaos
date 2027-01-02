# T024 · Pilota sui domini dedicati

## Requisiti e accettazione indipendente

Rischio critico per l'isolamento tra dati di prova e ordini reali. Dopo il
passaggio, una pubblicazione del Pilota deve raggiungere solo i propri cinque
ingressi. La disponibilità degli host storici di Produzione non può mascherare
un guasto del Pilota né determinare il risultato del suo collaudo.

- Il progetto Admin risponde su admin e rider distinti, Client sul nome esatto
  e sul wildcard delle sedi, API sul nome esatto, Landing su pilot.pizzaos.app.
  Il wildcard non può sostituire i quattro sottodomini espliciti.
- Un alias mancante, reindirizzato o assegnato al progetto sbagliato blocca
  le promozioni. Se il difetto appare durante la promozione, il registro
  conserva la lettura finale e non può attestare un rilascio verificato.
- Build e runtime usano esclusivamente gli host tecnici, inclusi i ritorni
  di login, l'anteprima demo, l'onboarding e le comunicazioni del Pilota.
- La modalità che verifica anche i cinque ingressi storici continua a
  richiederli tutti. I registri anteriori al trasferimento restano leggibili.

## Contratto di rilascio

Il workflow Pilot autorizzato su main legge PIZZAOS_PILOT_ALIASES. Il valore
dedicated richiede i soli indirizzi dedicati e il wildcard *.pilot.pizzaos.app
sul progetto Client. enabled conserva entrambi i gruppi di indirizzi, il
valore assente o vuoto conserva il profilo storico. Altri valori bloccano
il rilascio. Il primo passaggio tra profilo dedicato e profili precedenti
richiede un rilascio completo, senza riutilizzo di deployment.

La promozione Vercel resta un'operazione per progetto. Una risposta persa
richiede una rilettura dei binding e una riconciliazione esplicita, senza
retry automatico. Gli ID dei quattro progetti, le versioni e il tentativo
rimangono vincolati al registro precedente. Il cambio di variabile non
trasferisce domini e non assegna il wildcard. Prima di attivarlo occorre
predisporre i certificati, gli alias e i callback dedicati e coordinare la
finestra di passaggio con la pubblicazione di Produzione.

## Implementazione e verifiche

La selezione delle destinazioni governa le verifiche di titolarità e le prove
HTTP. Il registro dedicato identifica il profilo nella conferma e distingue
il wildcard dagli ingressi da interrogare. Prove deterministiche con porte
simulate per profili storici, trasferimento, incoerenze prima e dopo la
promozione, ambienti di compilazione ed esecuzione. Nessuna nuova capacità
MCP e nessuna scrittura sul provider nelle prove locali.
