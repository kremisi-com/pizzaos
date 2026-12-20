# Coordinatore locale · rischio critico

## Requisiti e prove indipendenti

Una volta per giorno civile di Roma con l'app aperta, anche dopo riavvio o cambio d'ora.
Il lettore superadmin può chiedere esecuzioni aggiuntive, anche da un altro dispositivo.
Due clic simultanei, il rientro online con richiesta pendente e l'avvio automatico
sovrapposto producono un solo lavoro. Un clic successivo al completamento è distinto.
Solo Codex con accesso ChatGPT. Nessuna chiamata al modello a riposo.
Livello 2 per tutti i profili, analisi e proposte. Vietati modifiche operative,
Issue, modifiche del codice o delle priorità approvate, invii e spese.
Verificare rifiuto di un altro account, credenziale errata o revocata, risultato
tardivo, storico immutato dopo errore e ripresa dopo perdita della risposta.

## Contratto pubblico

restaurant-onboarding possiede la coda. GET e POST /platform/agents/run con
sessione superadmin e lettore corrente per ID ed email. POST accetta solo
expectedId dell'ultima esecuzione osservata (null se assente). Se cambiato
restituisce lo stato corrente senza riaccodare. Nessun parametro di esecuzione.
Alla perdita della risposta rileggere, mai ripetere automaticamente il clic.
Scartare risposte superate o dopo cambio account e nascondere alla perdita
del focus. Mantenere la selezione storica per istante durante l'aggiornamento.

MCP privato /mcp/agents del pilota, solo processo locale con credenziale
dedicata associata al lettore ancora superadmin. agents_claim acquisisce
atomicamente un lavoro con identificativo del tentativo e restituisce
l'ultima base. Un tentativo interrotto scade e richiede un nuovo avvio.
agents_finish chiude solo quel tentativo, con errore esplicito o un risultato
completo per il sottoinsieme analizzato e SHA. A parità di tentativo e dati
JSONB il replay conferma il risultato, valori diversi sono rifiutati.
L'ordine degli array conta. Nessuna sostituzione di base cambiata.

## Disegno interno

Serializzare le transizioni in PostgreSQL. Unica transazione per chiusura
e nuovo rapporto append-only. Campi omessi preservati, null non ammesso
nelle valutazioni. Mantenere per agente data e revisione dell'ultima analisi.
Il processo Windows controlla l'app e la coda, separa credenziali e modello,
usa una copia pulita del main remoto e valida l'output prima della pubblicazione.
Solo il proprietario del DB può autorizzare il processo. Nessun segreto in Git.
