# OTP per sede

Rischio critico per isolamento, costi e identità. Il superadmin amministra le due integrazioni centralizzate globali e quelle di ciascuna sede. Profilo e accesso generico usano il globale. Checkout individuale e di gruppo usano la sede. Una verifica completata resta di proprietà dell'account.

## Accettazione indipendente

A in produzione e B in sandbox possono coesistere senza condividere budget o destinatari. C senza configurazione non invia. Nessun invio live nel test, nessun invio in sandbox fuori lista o tramite credenziali live. Un host vincolato rifiuta una sede diversa. Cambiare sede o modalità non duplica una richiesta, non trasferisce una spesa e non verifica codici con il servizio sbagliato. Due richieste sull'ultimo credito producono al massimo un invio. Antiabuso condiviso. Nessun segreto al browser. Operatori e clienti esclusi dalla gestione.

## Contratto

checkout-api possiede GET e PATCH del registro platform/integrations. Ogni scheda ha ID opaco, provider e sede eventuale. Solo superadmin. Una patch per scheda con expected/value per campo, omissione conserva, null non valido. Sede esistente, prerequisiti e confronto verificati nella transazione di scrittura con audit. Campi indipendenti convivono, conflitto conserva la bozza. Conferma esplicita, nessuna coda. Risposta persa richiede rilettura prima del retry. Cambio vista conserva bozze, risposte tardive non sostituiscono altre schede. GET customer-contact e POST phone-verifications accettano storeId facoltativo per il checkout, assenza per profilo, null vietato. La sessione identifica il cliente. La policy viene riletta prima dell'invio. Un retry con diversa sede è conflitto.

## Disegno interno

Registro esistente con chiavi distinte per sede e canale, nessuna copia implicita delle policy globali. Vincolo host lato API. Conservare la modalità della prova per selezionare il provider anche dopo una risposta incerta. In produzione sandbox usa credenziali separate, nel test solo le credenziali di test esistenti. Extra esclusi: messaggistica commerciale, attivazioni, invii e cambi di piano reali.

## Riesame e verifiche locali

Revisione indipendente del percorso e specialistica di isolamento concluse senza blocchi dopo le correzioni. Un duplicato delle credenziali operative sotto prefisso Sandbox rende il provider indisponibile. Il contratto PATCH usa la query id per supportare chiavi più lunghe del limite del router. La UI presenta requisiti della bozza, l’adapter conserva una sede esplicita e rifiuta discrepanze. I due concorrenti sull’ultimo credito hanno numero e IP distinti, con rifiuto esplicito per budget. Inclusi casi di cambio di sede, modalità e replay.

PostgreSQL 18 locale con schema e migrazione verificati. Suite API, client e admin eseguite. Ripetuti separatamente con esito positivo il controllo del benchmark con Node 24, il contratto schema dopo timeout, la telemetria con database dedicato e il test di conferma fattura. Ripetizioni mirate verdi su 176 casi API, 116 client e 23 admin. Browser superadmin con registro simulato, HTTP e persistenza provati separatamente. Nessuna prova di invio esterno, modifica di account o abilitazione reale.

Verifica browser finale con pnpm e2e:pilot superata, otto casi individuali e due di consegna. Superato anche il caso ospite checkout-alignment. Lint, typecheck, build dei tre moduli, architettura e copertura MCP controllati localmente.
