# Assegnazione automatica delle consegne

Rischio critico per visibilità dei dati dei clienti, autorizzazioni e concorrenza. Estende [F12–F14](../../product-definition/flows/operations-and-delivery.md). La disponibilità commerciale al lancio resta una decisione separata.

## Requisiti e accettazione indipendente

- Un ordine a domicilio entra nel carico del rider al passaggio a pronto da reparto o dettaglio. Resta pronto e il cliente non riceve la partenza. I ritiri restano esclusi. La pianificazione privilegia puntualità, efficienza e solo a parità minor numero di consegne nella giornata locale della sede.
- Un cambio di stima o un nuovo ordine conserva la scelta automatica o manuale valida. Senza rider reali disponibili la comanda resta pronta, visibile al gestore e rivalutata alla disponibilità. Il gestore può intervenire. Niente assegnazioni automatiche a rider fuori turno, disabilitati, indisponibili, in viaggio o in rientro.
- Rider e gestore possono dichiarare indisponibilità. Si rivalutano le pronte, senza sottrarre tappe in corso. Offline e GPS negato non implicano indisponibilità.
- La webapp preseleziona le pronte e consiglia se attendere in funzione delle promesse. Il rider decide. Confermando due ordini su tre partono soltanto i due selezionati. Il terzo torna alla pianificazione. Se il gestore ha spostato una tappa, la conferma superata fallisce integralmente e il vecchio rider perde accesso.
- Il piano anticipa il rientro. Anche dopo la stima occorre conferma del rider o gestore. Una conferma anticipata con tappe attive o relativa al giro precedente non libera il rider.
- Tempo reale, suono e push al destinatario dopo il commit. Nessun replay da riconnessione. Permessi negati e guasti del provider non bloccano le operazioni.

## Contratto pubblico previsto

La partenza con rider è riservata al rider assegnatario. L’operatore conserva soltanto «Senza rider», anche quando esiste una proposta di giro.

checkout-api possiede scritture e autorizzazioni. Ogni mutazione verifica identità, sede, permessi, revisione e vincoli nella transazione che aggiorna ordini, assegnazioni, rider, revisioni e notifiche. Le letture rider espongono solo il proprio carico e dati minimi. Il gestore opera nella propria sede.

- Disponibilità richiede rider, stato esplicito e versione osservata. Rientro richiede anche il giro atteso. Nessuna riattivazione implicita di account disabilitati.
- Conferma carico richiede sede, versione del carico, identificatore idempotente e sequenza non vuota di ordini distinti del rider. Omissioni e null non validi. Verifica anche le assegnazioni escluse prima di liberarle. Un duplicato identico non ripete gli effetti. Riuso con contenuto diverso in conflitto.
- Assegnazione manuale verifica ordine e assegnazione attesa, inclusa assenza esplicita. Le scritture preservano campi indipendenti. Nessuna sostituzione silenziosa della versione attesa.
- Dopo conflitto o risposta incerta rileggere prima di riprovare, preservare selezione compatibile e richiedere nuova conferma su conflitto. Ignorare risposte tardive dopo cambio di risorsa. Invalidazioni durante scritture richiedono riconciliazione.
- Iscrizione push solo per sessione rider valida, con controllo del destinatario al dispatch. Nessun dato del cliente nel payload.

## Disegno interno

Estendere il pianificatore della bacheca vincolando le assegnazioni valide. Separare le stime future dalla disponibilità per la presa in carico. Verificare su PostgreSQL con processi distinti, conflitti, risposta persa e rollback. Esercitare le sessioni cliente, gestore e rider nel browser. Distinguere verifiche locali, pilota e dispositivi fisici.

## Evidenze di sviluppo

Le prove locali verificano la presa in carico nei due ingressi, la concorrenza PostgreSQL, l’esclusione di una tappa, la conferma di rientro, il cambio turno, la perdita di una risposta e il cambio di sessione durante una push. Il servizio mantiene isolata la simulazione MCP sandbox. Nessun nuovo strumento operativo MCP.

La revisione indipendente ha individuato lacune nel cambio turno naturale, nella riassegnazione in viaggio, nella stima al termine del giro, nel consiglio di attesa, nella riconnessione audio e nel blocco durante la rilettura. La revisione specialistica ha rilevato la vecchia partenza HTTP, la sovrascrittura manuale concorrente, la selezione incompleta dello stato persistente e il cambio di sessione push. I riesami delle correzioni non hanno segnalato ulteriori blocchi. Il percorso di riconnessione è stato verificato staticamente e il comportamento audio nel test del componente.

Nel browser locale `pnpm e2e:pilot` ha superato otto scenari ordini e due scenari estesi. Il primo conferma il rientro prima di riutilizzare il rider. I due scenari di `playwright.delivery-tracking.config.ts` verificano anche il carico dal dispositivo e la risposta persa della partenza senza rider. La conferma del rientro resta nascosta al gestore durante il giro, come verificato dal test del pannello. Sono state riallineate le impronte dei due contratti pubblici senza aggiungere strumenti MCP.

Queste verifiche non attestano un rilascio, l’invio reale del provider Web Push o la ricezione su un dispositivo fisico.
