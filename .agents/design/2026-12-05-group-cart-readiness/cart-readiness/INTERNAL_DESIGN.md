# Design interno

Diagnostica pura app-local a partire dai cataloghi correnti e validator pubblici resolveMenuComposition/resolveMealComposition. Nome degli extra rimossi recuperato soltanto dal riferimento inventario esplicito, mai dalla somiglianza fra nomi. Ogni issue contiene persona/indice e motivi; non altera le selezioni.

La schermata calcola la readiness a ogni render. Conserva il solo fatto che sia stato tentato il passaggio, non una seconda copia delle righe. Al clic invalido impedisce la navigazione, mostra le issue e porta focus/scroll sulla prima riga corrente; apre details se chiusa. Catalogo/context incompleto non autorizza la navigazione. Accesso diretto con issue note compone cart anziché checkout. Tentativi pendenti hanno precedenza. Le conferme server restano autorevoli per tutto ciò che cambia dopo il controllo.

Checklist: dettagli sulla riga; nomi da dati; nessuna modifica automatica; quote congelate escluse; promozioni per attivazione; caricamento distinto; focus accessibile; aggiornamenti ricalcolati; checkout diretto protetto; recupero mantenuto; azioni conflitto nel dock; test, docs e diff puliti.
