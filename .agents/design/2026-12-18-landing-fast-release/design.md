# Verifica e pubblicazione della presentazione

## Requisiti critici

Obiettivo di 2–5 minuti dalla PR alla verifica online, misurando anche attesa e gruppo. Il confronto reale della #34 deve selezionare la landing e mantenere le prove delle demo. Un cambio anche minimo a dati, eventi, collegamenti, import, codice di test o pipeline richiede la suite completa. Nessuna scorciatoia per rispettare il tempo.

## Contratto

Il classificatore della base decide dalle due revisioni Git. Per la coda e per main si possono riusare solo controlli riusciti dello stesso repository e workflow, sullo stesso albero e base e per la stessa superficie. Le dipendenze si verificano anche nel gruppo. Mancanza di prove o nuova base richiedono nuovi test. I job non privilegiati non trasferiscono codice o cache eseguibili al rilascio.

Il workflow protetto di main possiede la pubblicazione. L'unità di scrittura mirata è la promozione di un singolo progetto. Servono main corrente, ultimo registro verificato sulla base, quattro deployment e cinque domini concordi, schema valido. Nessuna migrazione nel percorso mirato. Con base discontinua servono controlli completi. Deriva, risposta incerta o smoke fallito bloccano il successo e richiedono riconciliazione prima del recupero. Nessuna nuova azione MCP.

## Verifica

Riprodurre il diff storico con Git, alterarlo con casi negativi e verificare prove CI mancanti, non attendibili e obsolete. Eseguire i test di rilascio e browser, la revisione indipendente e specialistica. Distinguere il tempo del primo rilascio completo della pipeline da una successiva esecuzione mirata.
