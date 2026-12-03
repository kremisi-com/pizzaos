# Writer commerciale per entità: disegno interno

## Stato e confine

Questo disegno implementa REQUIREMENTS e CONTRACT_DESIGN dell'unità. La factory nuova conserva l'iniezione nelle factory server esistenti, ma rifiuta qualsiasi lettura/scrittura priva di selezione. Il callback globale rimane supportato soltanto dagli adapter legacy/fixture: non è un fallback del runtime nuovo. La conversione lossless preparatoria non è il writer commerciale e non viene ricomposta per servire una richiesta.

Le entità canoniche appartengono a checkout-api. `entity-ordering-repository.ts` coordina selezioni e transazioni; `entity-ordering-storage/` possiede codec canonici, materializzazione, risorse, ledger, import e fence. I moduli dominio mantengono prezzi, permessi, transizioni e contenuti. La composizione degli effetti rimane nel minimo owner comune del servizio. Nessuna app accede a tali internals.

## Contratto server di selezione e contesto

Estendere OrderingRepository con secondo argomento di selezione in read/transact e secondo argomento di contesto nella callback. Gli argomenti sono opzionali strutturalmente per mantenere compilabili le fixture in-memory esistenti; il nuovo adapter li rende obbligatori a runtime. Tutti i wrapper/decoratori propagano entrambi, senza ricreare una transazione. Una selezione non è ricavata analizzando la funzione o la route HTTP.

La struttura di selezione contiene:

- `kind`: pricing, order, checkout, group, group-context, store, identity, preferences, orders, groups, promotions, email, email-list, push, analytics, site, provider o maintenance;
- `operation`: operazione esplicita nella famiglia (notes, transition, addition, reconcile, refund, quote, create, join, transfer, pay-share, checkout, claim, finalize, ecc.);
- identificatori necessari: storeId/orderId/groupId/customerId/actorEmail/subscriptionId/recipientHash/sessionId/endpointHash/subdomain/providerId, secondo famiglia;
- `principals`: sole identità server canoniche `actor:<id>` / `guest:<digest capability>` pertinenti; non esporre capability al database dei metadati o ai log;
- `requests`: coppie famiglia/chiave originale esatta per i registri idempotenti coinvolti; mai aggiungere storeId all'ambito checkout cliente+chiave;
- `creates`: identificatori di dominio nuovi assegnati prima della callback (ordine, aggiunta, gruppo, partecipante o quota); non eseguire il callback per scoprirli;
- `plan`, soltanto per prenotazioni: configurationRevision, ingredientIds, slotIds, reservationOwnerIds, couponIds e customerId del wallet coinvolto; contiene riferimenti/revisioni, mai prezzi fidati ricevuti dal browser.

Il loader valida i campi obbligatori per kind/operation e nega combinazioni incomplete. `orders/groups/email-list/analytics` sono selezioni di consultazione, non autorizzano mutazioni economiche di tutte le righe lette. `maintenance` è riservato ai comandi operativi controllati e produce target identificati, elaborati poi singolarmente; non consegna un draft dell'intero sistema.

`OrderingContext` contiene soltanto informazioni non persistibili della transazione:

- selezione validata e riferimenti/versioni materializzati;
- `loadedOrderIds`, `loadedGroupIds` e insiemi delle collezioni complete nel rispettivo owner, distinguendo ID richiesto ma assente da ID non caricato;
- `availability`: storeId, ingredienti coperti, `reservedIngredients`, ricette delle `ownReservations`, `slotOccupancy`, occorrenze prenotate richieste e relativo activeCount;
- `benefits`: couponUsage globale/personale per i soli coupon coperti e riepiloghi wallet per i clienti coperti;
- cambiamenti osservabili e informazioni necessarie al planner/effetti locali.

Il contesto si propaga esplicitamente ai calcoli che lo usano. Se una callback del nuovo repository richiede disponibilità/coupon/wallet non coperti, il getter lancia un errore interno di selezione; non restituisce zero e non ripiega su scansioni delle mappe. Le fixture prive di contesto mantengono il proprio snapshot completo e i calcoli legacy per il confronto comportamentale durante il refactoring.

## Draft locali e semantica dei dati omessi

Si riusano i trasformatori esistenti con un draft locale delle sole entità selezionate. Questo non autorizza funzioni che assumono che la mappa contenga il mondo intero.

- `state.orders[id]` è utilizzabile soltanto per ID materializzati o dichiarati in creates. GetOrder distingue assenza reale da selezione incompleta.
- Ricerca pending checkout, gruppo operativo, utilizzo coupon, disponibilità e wallet non passano più da Object.values delle mappe: usano contesti/indici espliciti.
- Il loader conserva un before per ogni riferimento letto e il suo owner. Una riga non caricata non entra nel diff e non può essere eliminata per omissione.
- Le collezioni complete di un aggregato (partecipanti/quote del solo gruppo, aggiunte del solo ordine, bozze del solo workspace) possono essere trasformate come array. Collezioni parziali globali (messaggi, movimenti, iscrizioni) producono soltanto update/delete di ID effettivamente caricati e autorizzati dalla selezione.
- Creazione è `before=null` della specifica PK verificata, non «manca dalla mappa precedente». I journal non ricreano termini per ordini storici caricati come supporto.
- Vecchi events/cursor non vengono materializzati nelle mutazioni normali né modificati: la copia congelata rimane nell'evidenza di migrazione.
- La normalizzazione `records(state)` diventa normalizzazione del gruppo target; niente rimozione deadline/assegnazione nomi attraversando tutti i gruppi. Le normalizzazioni legacy necessarie vengono svolte e confrontate nell'import.

## Modello canonico e indici

Il documento per singola entità rimane JSONB quando utile; i filtri e le relazioni sono strutturati. Nessun record sede contiene ordini/gruppi come nuova fonte autorevole.

| Record/ledger | Identità e contenuto | Indici o riferimenti |
|---|---|---|
| Sede/catalogo | storeId, dati commerciali e configurazione senza giacenze duplicate | sottodominio univoco, revisione configurazione |
| Ingrediente | storeId+ingredientId, metadati, stock nullable | inventario sede; chiave risorsa ingrediente |
| Workspace menu | storeId, revision, massimo20 bozze | sede |
| Ordine | orderId, dati canonici, snapshot economico e aggiunte del solo ordine | storeId/customerId/status/createdAt/submittedAt; groupId se presente |
| Gruppo | groupId, partecipazioni e quote del singolo gruppo, richieste congelate e riferimenti ordine | storeId/status; ordine corrente e previousOrderIds |
| Richiesta idempotente | famiglia+chiave originale, hash/payload/riferimenti invariati | PK digest famiglia+tupla, verifica tupla originale |
| Contesto identità-sede | principal+storeId, puntatore preferito e indice dei gruppi operativi | actor/guest collegati; conflitti legacy conservati |
| Presenza checkout | customerId+storeId, ordini pending e categoria individuale/gruppo | soltanto tentativi non risolti, non storico |
| Riserva ingredienti | tipo owner+ownerId, ricetta tracciata e stato | orderId/groupId/storeId; righe ingrediente |
| Disponibilità ingrediente | storeId+ingredientId, totale attualmente riservato | proiezione ricostruibile delle riserve |
| Occupazione slot | orderId, slotId originale, estremi fotografati, counted e active | storeId/slotId/data; include completed |
| Contatore slot | storeId+slotId, counted/activeCount | proiezione del ledger occupazioni |
| Calendario protetto | storeId+data locale e fasce originali | solo date future pertinenti al calendario letto |
| Programma/coupon | programma sede e coupon ID/codice | codice univoco per sede |
| Impegno coupon | orderId+couponId, cliente, reserved/consumed/released | totali per coupon e per cliente |
| Wallet/termini | movimenti ID, termini congelati orderId, riepilogo cliente-sede | orderId per journal; customerId/storeId per consultazione |
| Notifica quota | notificationId e payload privato congelato | gruppo/ordine; deduplica sorgente email |
| Email/push | ID messaggio, dedup key, payload, stato/lease/retry | queueId+position; pending head; storeId per overview |
| Queue metadata | email orderId+recipientHash o subscriptionId push | head, nextPosition, membershipGeneration |
| Subscription | subscriptionId e dati privati endpoint/sessione/cliente/sede | endpointHash, sessionId, customerId/storeId |
| Analytics | orderId e journal terminale originale | sede/data terminale; rettifiche rimborsi |
| Delivery | riderId, assignment orderId, issue orderId | email verificata/sede/attivo; riderId |
| Provider lookup | providerIntentId e target order/addition/group/payment | PK providerId; riferimenti multipli ammessi |
| Provider confirmation | intentId e conferma privata del solo intento | orderId/additionId; nessuna revisione pubblica autonoma |
| Rate limit | chiave operazione/principal o digest rete | finestra della sola chiave richiesta |
| Appartenenza | storeId+email normalizzata | actor-email/sede |
| Preferenze | customerId | PK cliente |

La PK namespace/id di persistence è utilizzabile anche per indici deterministici, ma gli ID di dominio non sono indici di array. Per le chiavi composte oltre200 caratteri usare SHA256 della tupla canonica conservando la tupla nel documento, senza modificarne l'ambito.

L'artefatto `ordering-snapshot-conversion.ts` usa hash di percorsi e layout per conservare la struttura originale. Rimane evidenza lossless di import/confronto. Non viene usato come indice operativo né ricomposto nel runtime. Il traduttore canonico deriva i record sopra, ripristina una vista di confronto soltanto durante migrazione e verifica che non siano perse informazioni. Manifest e sorgente restano congelati; non sono una seconda fonte aggiornata dal writer.

## Acquisizione risorse e pianificazione

La fondazione deve supportare risorse shared/exclusive: lettori di configurazione/calendario/programmi si condividono la risorsa, i rispettivi editor la prendono esclusiva. Duplicati adottano la modalità più forte; le risorse sono ordinate stabilmente. Nessun upgrade tardivo. Mutazioni di entità richiedono risorsa esclusiva propria o un invariante parent esplicito documentato dal relativo owner.

Per checkout/aggiunte/quote:

1. Leggere prima il registro idempotente pertinente. Se presente, verificare hash e recuperare l'ordine/richiesta originale senza verificare il nuovo contesto carrello o la disponibilità corrente.
2. Eseguire preflight puro in read-only per ottenere ricetta, slot candidato, coupon/riserva/wallet necessari e revisione configurazione. Il carrello resta input non fidato; il servizio calcola tutti i valori.
3. Generare gli ID nuovi e comporre selection+plan.
4. Acquisire richiesta, contesto, aggregati e risorse S/X nell'ordine deterministico.
5. Ricaricare le entità correnti. Il loader risolve nuovamente la ricevuta idempotente sotto lock: se un altro writer l'ha appena creata, include l'ordine originale anche quando l'ID differisce dal nuovo pianificato. Quel ramo è recupero, non mutazione dell'ordine originale.
6. Verificare che configurazione/riferimenti siano quelli del preflight prima del work. Ricalcolare prezzi e fingerprint nella callback con dati correnti; nessun prezzo preflight è autorevole.
7. Se preflight fallisce per una disponibilità cambiata, rileggere il registro idempotente prima di propagare l'errore: un invio concorrente identico potrebbe aver appena consumato l'ultima risorsa creando l'esito originale.
8. Se il piano richiede nuovi ingredienti/slot non posseduti, interrompere prima dell'hook. Nessun callback economico o ammissione viene rieseguito automaticamente.

Le risorse di sola lettura condivise non introducono un mutex per sede. La modifica della configurazione, che incide su tutte le offerte, può invece bloccare intenzionalmente i checkout della sede durante la propria transazione.

Gli effetti/index derivati possono essere inseriti con SQL nello stesso beforeCommit sotto l'invariante parent già posseduto, con PK/deduplica, senza pretendere di chiamare EntityWriter.put su ID imprevedibili né aggiungere lock commerciali fuori ordine. Un messaggio appena creato non è visibile al dispatcher prima del commit; i successivi claim/finalize appartengono alla risorsa coda. Record con ciclo mutabile indipendente richiedono invece la propria risorsa dichiarata.

## Selezioni per servizio

| Famiglia e operazione | Dati presenti nel draft/contesto | Risorse write |
|---|---|---|
| identity/session | appartenenze del solo attore; sedi ID/metadata per superadmin | nessuna, read-only |
| site lookup | indice sottodominio e sede target | nessuna, read-only |
| preferences | preferenze del solo customerId | preferenza cliente |
| store catalog | configurazione, ingredienti, prossime14 giornate/protezioni, counter disponibilità e coupon sede | read-only |
| store save/publish/removal | workspace/configurazione, ingredienti e impegni coperti, occorrenze future prenotate | configurazione/workspace X; ingredienti toccati X; calendario X quando cambia; accesso S |
| pricing quote | store target, riserve aggregate, slot candidati, contesto attore-sede e benefici scelti | read-only, nessuna prenotazione |
| checkout | stessa selezione pricing più richiesta originale, pending checkout, nuovo ordine e contesto gruppo se presente | richiesta/context/order X; ingredienti ricetta/slot selezionato/benefici X; configurazioni S |
| order notes | solo ordine, appartenenza necessaria e dati minimi per effetti ordine | order X; accesso S; nessun inventario/gruppo/email estraneo |
| order transition | ordine, autorizzazioni e guardie della transizione | order X; assignment/rider S ove necessario; risorse aggiuntive soltanto per complete/cancel |
| order complete/cancel | riserve originali, ingredienti da consumare/rilasciare, occupazione e benefici dell'ordine, gruppo collegato se economicamente necessario | aggregati e relative risorse X; termini programma congelati, non corrente |
| order addition | ordine/aggiunte, richiesta originale, pricing delta, riserve del delta | order/request/reservation/ingredient X; nessuno slot aggiuntivo |
| order reconcile/refund | ordine/tentativi, conferme provider e allocazioni/riserve pertinenti | order/request/risorse effettivamente cambiate X; provider fuori lock |
| group context/create/join/transfer | gruppo target, gruppi correnti indicizzati delle sole identità, context actor/guest, richieste e pending individuale | group/context/request/rate-limit pertinenti X |
| group edit/rename/close | solo gruppo e autorizzazione partecipante | group X; context se cambia membership |
| group pay-share | gruppo/quote, richiesta, pricing quota e ricetta pertinente | group/payment/request/reservation/ingredient X; nessuno slot |
| group checkout | gruppo/quote pagate, ordine nuovo, richieste, context e pricing unpaid | gruppo+ordine e risorse trasferimento X; slot unico |
| group refund/settlement | gruppo, ordine/i collegati realmente coinvolti e relativi movimenti | group/order/request/benefici/journal X; nessuna lista di altri gruppi |
| promotions config/save | programma/coupon della sede, conteggi ledger e catalogo richiesto | programma/coupon/code index X; accessi/catalogo S |
| promotions wallet | programma e movimenti cliente-sede | read-only; le mutazioni economiche caricano solo summary+movimenti ordine |
| email dispatchFor | head della sola queue orderId/recipientHash e messaggio correntemente rivendicato | queue/message X; SMTP fuori lock |
| push configuration | sede e indice iscrizione cliente/sessione/origine/endpoint | read-only |
| push subscribe/unsubscribe | iscrizioni dello stesso endpoint e della sessione richiesta, relativi pending head | endpoint/index/subscription/queue X; verifica sessioni esterna fuori lock e controllo finale dei riferimenti |
| push deactivateSession | indice subscription della sola sessione, iscrizioni/code coinvolte | session index/subscription/queue X |
| push dispatchFor | subscriptionId e sua head, messaggio claimato | subscription/queue/message X; invio fuori lock |
| orders/groups/email-list/analytics | query autorizzate e indicizzate al proprietario e periodo | read-only; nessun uso come fonte dei contatori commerciali |
| provider lookup | indice intent/riferimento e tutti i target | read-only; riconciliazioni successive per target |
| maintenance/tick/cleanup | elenco indicizzato dei soli target pertinenti e loro ID | transazioni separate per target; niente draft globale o nuovo daemon |

Per ogni family il loader documenta quali mappe sono complete nell'owner e quali sono una selezione per ID. Qualsiasi helper che richieda una selezione differente deve dichiararla nel chiamante, non caricare automaticamente l'intero database.

## Calcoli di disponibilità e ledger incrementali

`ingredientsReserved` usa reservedIngredients del contesto, sottraendo soltanto le riserve proprie espressamente elencate (prepaid gruppo). `slotCount` e remainingSlots usano counter pertinenti; `occupiedOrders` viene sostituito dalle occorrenze aggregate e non costruisce IndividualOrder fittizi.

I delta vengono calcolati da before/after delle entità interessate e applicati una volta sotto le risorse possedute:

- Ordine attivo: riserva ingredienti quando `!reservationReleased && status!==completed/cancelled`.
- Aggiunta non applicata/non rilasciata: riserva propria; merge trasferisce alla riserva base, senza doppio incremento.
- Quota→ordine: rimozione owner quota e inserimento owner ordine nello stesso commit; contributo prepaid netto zero, eventuale unpaid si aggiunge.
- Saldo fallito: ripristino delle sole riserve prepaid fotografate nel groupCheckout; gli incassi non si annullano.
- Complete: consumo della ricetta tracciata originale, rilascio del totale riservato; ingrediente attualmente stock null non viene scalato. Le riserve non tracciate originali non vengono inventate dopo un rifornimento.
- Occupazione slot: `status!==cancelled && payment!==failed`, inclusi completed. activeCount distinto serve alla protezione configurazione. Chiave conserva storeId+slotId originale: per gli slot weekly l'ID incorpora già gli estremi; non aggiungere una data alla chiave dei vecchi slot cambiandone implicitamente i conteggi.
- Coupon: reserved durante pending, consumed dopo submission, released quando l'ordine è escluso dalle regole correnti. Rimborso monetario post-completamento non annulla automaticamente l'utilizzo.
- Reward e punti: termini originali ordine, stati reserved/spent/released; completamento e rettifica post-rimborso aggiornano movimenti/riepilogo una sola volta.

I counter stock/slot/coupon/wallet devono poter essere ricostruiti dai ledger con lo stesso risultato. L'API admin non scrive counter separatamente. Una read wallet può caricare i propri movimenti storici per mostrarli, ma una prenotazione usa il riepilogo e i soli movimenti interessati.

## Effetti atomici e pubblicazione

I decoratori globali vengono convertiti in effetti locali che ricevono selection/context e before/after di ID effettivamente cambiati. Confrontare le proiezioni osservabili, non l'intero draft come se fosse uno snapshot globale.

1. Applicare transizioni canoniche, riserve, utilizzi e movimenti nel medesimo SQL transaction.
2. Congelare email/push/analytics delle nuove transizioni. I destinatari push sono quelli presenti al confine della transazione; l'indice subscriber cliente-sede è letto sotto lock S, subscribe/unsubscribe usa X. Nessun replay storico.
3. Aggiornare le queue metadata. Head e membershipGeneration permettono di pianificare senza caricare tutti gli invii storici. Claim/retry non cambiano la generazione di appartenenza; enqueue/retire sì.
4. Derivare job soltanto per ordini, gruppi collegati e code cambiate. Conservare chiavi economiche e generazioni; ammettere il dispatcher prima del commit con lo stesso budget3s.
5. Applicare contributi Realtime e grant nella parte finale, dopo ammissione, poi COMMIT. Nessun lock scope sede viene tenuto durante l'attesa remota soltanto per pubblicare una revisione.

Per Realtime usare una proiezione per source entity→scope/topic con hash locale prima/dopo. Un cambiamento locale osservabile incrementa atomicamente una volta ciascuno scope/topic coinvolto; non usare un hash della collezione parziale in value_hash come sostituto dell'hash globale. Il bootstrap confronta contributi, senza resettare revisioni.

Grant: conservare fonti distinte (membership, partecipazione, rider ecc.) e aggiornare count/materializzazione sotto arbitraggio della stessa chiave grant. Un decremento non può cancellare una grant aggiunta concorrentemente da un'altra fonte. Ordinare gli aggiornamenti di tutte le chiavi scope/grant per evitare inversioni. Sessioni restano predicato SQL live.

L'ordine SMTP è per order/destinatario; push per subscription. Sequenze storiche e Message-ID sono conservati. Nuovi messaggi usano posizione di coda locale e ordinamento amministrativo per sede assegnato alla pubblicazione finale; non un nuovo contatore globale. Lease/claim persistiti sopravvivono all'import e un finalize confronta il token. L'invio esterno resta at-least-once.

## Lookup provider e confini esterni

Il provider lookup indicizzato contiene tutti i target: lo stesso saldo può apparire nell'ordine canonico e nel registro gruppo. Non assumere un solo destinatario. Intent, refund e riferimenti di fallback vengono verificati rispetto alle entità canoniche; firma raw e controllo ambiente rimangono invariati.

Il webhook legge lookup, riconcilia i target tramite i comandi canonici e registra la ricevuta soltanto dopo il salvataggio/ammissione durevole necessari. Duplicati e fuori ordine riusano gli identificatori persistenti. Stripe/cancel/refund, SMTP, push e geocoding restano fuori dai lock commerciali; le relative risposte sono applicate da nuove transazioni mirate con rivalidazione dello stato.

## Import, fence e attivazione

Applicare lo schema esplicitamente. Dry-run conversione è read-only e produce hash/conteggi senza contatti. Apply richiede expectedSourceHash, ambiente/database test e non attiva il runtime. Costruire record canonici e counter da una fotografia congelata, quindi confrontare la vista ricostruita semantica con la sorgente senza omettere campi sconosciuti.

Un record di controllo storage contiene fase/epoch/versione schema e stato di attivazione. La factory nuova fallisce service_unavailable se non attivata/coerente. Il nuovo writer non aggiorna un record globale ad ogni mutazione: al più verifica l'epoch di ammissione sotto protezione condivisa. La transizione operativa/fence usa protezione esclusiva; niente mutex di tutte le mutazioni.

Prima dell'attivazione, il fence PostgreSQL blocca INSERT/UPDATE/DELETE del vecchio snapshot anche da workflow/deployment precedenti. Freeze comprende HTTP, webhook, job e run già entrati nell'esecutore. Inventario, invalidazione generazioni e riemissione controllata sono parte del cutover. Il writer nuovo non legge snapshot o manifest per soddisfare selezioni mancanti.

Dopo nuove scritture il vecchio snapshot congelato non è un rollback valido. Recupero in avanti o conversione inversa verificata a scritture ferme; effetti provider già avvenuti vengono riconciliati. Nessun cutover PG17→18 e nessuna nuova retention implicita.

## Allineamento dei chiamanti e ordine di integrazione

1. Pubblicare tipi selection/context e propagazione nei wrapper prima di comporre il runtime nuovo.
2. Estrarre ingressi espliciti pricing/calendar/benefits e mantenere risultati/fingerprint delle fixture.
3. Nuovo adapter/schema/import/fence e test indipendenti PostgreSQL.
4. Ordini/gruppi e resource/benefit ledger coerenti; nessun percorso economico rimasto sul vecchio writer quando si attiva.
5. Effetti locali, outbox, delivery, Realtime e job; nessuna scansione globale nei decorator.
6. Root integra execution-runtime, realtime/http, bootstrap, migrate, import/cleanup script e benchmark. Togliere accessi SQL diretti allo snapshot dal nuovo percorso, inclusi i dry-run operativi.
7. Nuova candidata completa: collaudo concorrenza/crescita e cloud, confronto dati e cutover autorizzato.

## Checklist requisiti

- R1/R9/R13: selezioni obbligatorie, note solo ordine, nessuna ricomposizione storica, concorrenza S/X stessa sede e sedi diverse.
- R2/R3: ultimo slot/scorta, completed occupato, null preservati, owner riserve e trasferimenti atomici.
- R4/R5: ambiti idempotenza invariati, receipt prima del nuovo contesto, race create/join/checkout e collegamento guest/account protetti.
- R6/R10: ledger/counter coerenti, termini economici originali, rimborsi post-completed conservano comanda/data e rettificano una volta.
- R7: lookup provider indicizzato multi-target, receipt dopo lavoro durevole, nessun invio sotto lock.
- R8/R11/R12: effetti+ammissione atomici, code locali/lease, revisioni incrementali e fonti grant concorrenti corrette.
- R14/R15: schema e attivazione espliciti, fence vecchi writer, aggiornamento di tutti i caller/SQL/script, un'unica fonte canonica e nessuna cancellazione/retention implicita.
- Test: zero dipendenza di parsing/SQL da storico estraneo, due ordini disgiunti stessa sede mentre un terzo è sospeso, ultimo utilizzo coupon/punti, idempotenza concorrente con disponibilità consumata, schema non pronto, rollback ammissione e ripartenza workflow.
