# Operazioni, preparazione e consegne

Owner: checkout-api per ordine, riserve e avanzamento; modulo consegne per assegnazioni e problemi; admin/rider per le interazioni. Copre F12–F14 e D17/D18/D36/D49/D54/D57/D58. Esiste un solo ordine autorevole condiviso con cliente, [pagamenti](customer-ordering-and-payment.md), [promozioni](promotions-and-loyalty.md) ed [email](operational-emails.md).

## Percorso principale

Nel [carrello condiviso](group-ordering.md), il primo pagamento rende visibile «Ordine di gruppo ancora in corso»: la pizzeria consulta scelte/riserve e rimborsa quote o intero gruppo, senza accettare o preparare. Solo la conferma finale autenticata del creatore avvia il percorso sotto. Dopo invio il rimborso per quota conserva la comanda e restituisce il denaro al finanziatore effettivo; l'annullamento completo restituisce tutti i pagamenti. I contanti dovuti escludono sempre gli anticipi carta. I gruppi aperti non scadono: la pizzeria può annullarli e liberare le riserve tramite rimborso.

1. L'ordine in contanti inviato o con carta confermata entra nella coda della sede in attesa di accettazione. La coda mostra scadenza, importi, contatti, articoli, note e stato pagamento/rimborso. Revisioni Neon Realtime invalidano le letture pertinenti, senza avanzamenti simulati nel browser o polling dati.
2. L'operatore accetta, avvia la preparazione e dichiara l'ordine pronto. Per il ritiro completa e registra i contanti dovuti. Per la consegna può assegnare un rider in anticipo oppure scegliere il rider quando avvia la consegna dal dettaglio dell'ordine.
3. Il rider vede solo le consegne proprie pronte/in corso, nella sequenza suggerita per il giro. Può avviare le proprie consegne pronte e completare quelle in corso. La transizione canonica aggiorna scorte, incasso contanti, punti, analytics ed email una sola volta.
4. Completati e annullati escono dall'elenco consegne attive. La coda/storico restano nel servizio dopo riavvio. La navigazione admin e la scelta sede sono descritte nelle [interfacce](poc-and-interface.md).

Il completamento effettivo, da operatore per ritiro o da rider per consegna, programma nella stessa transazione la [richiesta recensione Google](customer-profile.md#richiesta-recensione-google-dopo-ordine) se attiva e con consenso email: ore 10 del giorno successivo e limite 180 giorni cliente/sede. Nei gruppi riceve soltanto l'organizzatore. Preparazione, partenza e anticipi dei partecipanti non programmano la richiesta.

## Scelta del rider all'avvio

Dal dettaglio di un ordine a domicilio Pronto, **Avvia consegna** apre una scelta singola. L'elenco mostra i rider abilitati della sede. La preselezione usa l'assegnazione attiva dell'ordine, l'unico rider abilitato oppure il rider dell'ultima consegna completata con assegnazione nella sede, se ancora abilitato. In assenza di un suggerimento, l'operatore sceglie. **Senza rider** è sempre disponibile come scelta esplicita, anche quando la sede ha rider abilitati.

La conferma registra l'assegnazione e lo stato In consegna nella stessa transazione. La partenza manuale rimuove l'eventuale assegnazione e quindi non offre la posizione GPS al cliente. Annulla ed Escape chiudono la scelta senza avviare l'ordine. Se un altro operatore cambia l'assegnazione, il servizio rifiuta la conferma basata sui dati precedenti e l'admin rilegge la scelta da confermare. Se l'esito della richiesta è incerto, l'admin verifica stato e assegnazione prima di consentire un altro invio.

Gli ordini già In consegna si possono gestire dal pannello **Rider e consegne**. Quando la partenza è stata confermata dall'admin, il rider assegnato può scegliere **Seleziona tappa** nell'area rider e condividere la posizione dal proprio dispositivo. [Decisione](../decisions.md#scelta-del-rider-allavvio-della-consegna) · [Contratto](../../design/2026-12-07-dispatch-rider/dispatch/CONTRACT_DESIGN.md) · [Prova PostgreSQL](../../../services/checkout-api/src/dispatch.contract.test.ts) · [Prova browser](../../../tests/e2e/delivery-tracking.spec.ts)

## Percorso suggerito per il rider

L'area rider usa la posizione del dispositivo come origine di un giro aperto che riduce la distanza complessiva in linea d'aria, anche tra fasce orarie diverse. Le consegne già in corso restano in testa nel loro ordine di base. La parte successiva del giro si calcola dall'ultima di queste con coordinate valide. Una consegna pronta con coordinate non valide resta dopo le tappe calcolabili. Le consegne con un problema aperto restano visibili in fondo.

La posizione per calcolare il giro viene richiesta quando ci sono almeno due tappe da ordinare, quando la lista cambia e con **Aggiorna**. Le assegnazioni e le transizioni passano dal servizio e aggiornano la lista aperta tramite le revisioni esistenti. Se il GPS è negato o non disponibile, la vista mostra «Posizione non disponibile. Percorso calcolato dalla sede.» e usa le coordinate della sede per ciascun giro. I campioni di questo calcolo restano nel browser. L'ordine suggerito non limita le azioni sulle consegne.

Su `/tester/rider-path` del dominio admin, operatori di sede e superadmin simulano orario, posizione, pizzeria, fasce e carico degli ordini su una mappa OpenStreetMap di Busto Arsizio. L'esempio ripristinabile usa 15 km/h effettivi in linea d'aria, 3 minuti per cliente e 4 minuti per ritiro. L'orologio avanza su comando o eseguendo una tappa. Ogni evento rilevante entra nel registro locale con l'ora simulata.

Le fasce del tester si scelgono in timeslot contigui dalla scheda o dal marker della consegna. La durata globale parte da 30 minuti, accetta interi da 1 a 120 e conserva una selezione dopo un cambio soltanto se la nuova griglia ne riproduce gli stessi orari. Le nuove tappe iniziano con il timeslot corrente. Il posizionamento modifica le coordinate mantenendo mappa, zoom e inquadratura nel riquadro. [Flusso timeslot e contratto](../../design/2026-12-07-tester-timeslots/design.md).

Con «Aggiungi ordine simulato», l'operatore crea con un clic un ordine «Da ritirare» nel timeslot corrente. Il simulatore locale assegna il prossimo identificativo e una destinazione riproducibile nei dintorni del centro della mappa, aggiorna insieme scenario, giro e registro, e mostra subito la scheda e il marker modificabili. Se i parametri del giro sono incompleti, l'ordine resta nello scenario e il giro torna disponibile quando i dati sono validi. «Ripristina esempio» rimuove gli ordini aggiunti e riavvia la sequenza. [Verifica browser](../../../tests/e2e/operational-domains.spec.ts) e [contratto della simulazione](../../../apps/admin/src/test/rider-tester-timeslots.contract.test.ts).

Il tester valuta anche l'inizio della fascia e confronta il giro a bordo con le varianti che passano in pizzeria prima delle nuove consegne. Gli ordini ritirabili nella stessa sosta condividono il tempo di ritiro. Un rientro suggerito preserva la puntualità degli ordini a bordo e non aumenta i loro ritardi già stimati. Se il nuovo carico può essere puntuale soltanto a costo di peggiorare il giro a bordo, il tester conserva il giro attuale ed espone gli ordini in conflitto con orari stimati e scadenza. Se il nuovo carico è in ritardo in tutte le varianti, mostra il giro compatibile con il carico a bordo e il ritardo stimato.

La distanza in linea d'aria è condivisa con l'area rider. Fasce, ritiri e conflitti di questo incremento appartengono al tester e lo scenario rimane locale alla pagina. La lista operativa rider conserva il suo calcolo. L'accesso al tester usa la sessione operativa e la separazione fra host admin e rider. [Requisiti e contratto del tester](../../design/2026-12-07-rider-timed-tester/design.md).

## Alternative e casi limite

- Scadenza o annullamento: si applicano tempi e rimborsi della [specifica ordine](customer-ordering-and-payment.md). Attesa cliente sospende la scadenza e mantiene riserve/slot finché l'operatore risolve; niente sostituzioni silenziose.
- Rider assente/non abilitato: nessun accesso operativo. Abilitare una email non invia un invito automatico. Ripetere l'abilitazione non duplica né riattiva implicitamente; riattivazione esplicita necessaria.
- Si assegnano solo delivery pronti/in consegna. Pickup, ordini terminali e rider di un'altra sede sono rifiutati. Assegnazione identica senza problema è idempotente.
- La prima assegnazione funziona anche quando la lettura per entità ha caricato soltanto i rider: le raccolte mancanti di assegnazioni/problemi vengono inizializzate localmente senza cancellare quelle persistite. Regressione PostgreSQL nel [test completamento e recensioni](../../../services/checkout-api/src/review-request.postgres.test.ts).
- Il rider segnala un problema con nota non vuota (massimo 2.000 caratteri) solo su consegna propria in corso. L'ordine resta in consegna; partenza/completamento sono bloccati finché l'operatore riassegna, anche allo stesso rider per un nuovo tentativo, oppure annulla secondo il flusso canonico.
- Riassegnazione fra lettura e azione: il vecchio rider perde accesso; il servizio ricontrolla l'assegnazione nella transazione di avanzamento. Il problema non completa l'ordine e ripetere la stessa nota non duplica eventi.
- Rider non può accettare/annullare, rimborsare, cambiare note cliente o configurare la sede. Riceve nome/telefono, indirizzo, note, articoli e contanti dovuti; non email cliente, identificativi Stripe o dati di magazzino.
- Rete interrotta o errore provider: mostrare stato autorevole e retry consentiti. Un rimborso fallito non significa ordine riaperto o rimborso già accreditato.
- Una riconnessione riallinea i dati dal servizio. Revoca e riassegnazione rimuovono i dati non più autorizzati; il rider autenticato può osservare la propria futura attivazione senza interrogazioni periodiche. Il segnale trasporta solo scope opaco, topic e revisione, non contatti o dettagli ordine.

## Condivisione della posizione

Il rider sceglie auto, scooter o bici. Dopo **Avvia consegna**, il servizio conferma la partenza e il browser può chiedere il permesso di condividere la posizione. Il rider può continuare la consegna anche se nega il GPS. L'account condivide al massimo una tappa. Una seconda partenza conserva la tappa già selezionata fino al cambio esplicito. Stop e cambio eliminano il punto precedente. Dopo il reload il rider può riprendere la condivisione della tappa.

Si invia al massimo un punto ogni 5 secondi, dalla pagina visibile e online. Una lettura fresca mantiene la condivisione quando il rider è fermo. Aprire un'altra app o bloccare lo schermo interrompe gli invii. La posizione è consultabile per 45 secondi dal campione accettato. Completamento, annullamento, problema, riassegnazione, disattivazione e logout revocano il punto. Una risposta persa viene riconciliata con la versione del servizio e un campione superato non riattiva la condivisione. [Requisiti](../../design/2026-12-07-live-delivery/tracking/REQUIREMENTS.md) · [Prove PostgreSQL](../../../services/checkout-api/src/delivery-tracking.contract.test.ts)

## Verifiche e confini

[Servizio ordini](../../../services/checkout-api/src/ordering-service.test.ts), [consegne](../../../services/checkout-api/src/delivery/delivery-service.test.ts), [integrazione](../../../services/checkout-api/src/pilot-extensions.test.ts), [UI rider](../../../apps/admin/src/test/rider-deliveries.test.tsx), [calcolo del percorso](../../../apps/admin/src/test/rider-path.contract.test.ts), [browser estensioni](../../../tests/e2e/pilot-extensions.spec.ts), [browser tester e host](../../../tests/e2e/operational-domains.spec.ts), [browser individuale](../../../tests/e2e/individual-ordering.spec.ts). Il percorso usa soltanto distanze in linea d'aria. Le evidenze sandbox datate sono nel [registro online](../../../services/checkout-api/online-deployment.md).
