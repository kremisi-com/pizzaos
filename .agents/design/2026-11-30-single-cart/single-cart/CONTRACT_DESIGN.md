# Contratti pubblici
- Conservare GroupContext {activeId: string|null; groups: GroupSnapshot[]}, con groups vuoto o con il solo gruppo corrente; conflitti eccezionali di login possono essere restituiti in conflicts?: GroupSnapshot[] senza attivarli o fondere partecipazioni.
- GroupSnapshot aggiunge name: string, stabile, e exitStatus?: "refund_pending" | "refund_failed" per l’uscita del partecipante corrente. I caller e fixture vanno aggiornati.
- GroupOrderingApi elimina activate. Nuovi metodi:
  leave(id: string, input: {revision: number; idempotencyKey: string}): Promise<GroupContext>;
  cancel(id: string, input: {revision: number; idempotencyKey: string}): Promise<GroupSnapshot>;
  transfer(id: string, input: {revision: number; lines: IndividualLine[]; idempotencyKey: string}): Promise<GroupSnapshot>;
  context/create/read/join/rename/replaceLines/close/quote/checkout/recover e pagamenti mantengono proprietà/ownership.
- HTTP POST /v1/pilot/groups/:id/leave e /:id/cancel, stesse protezioni origin/sede/demo/cookie, input stretto. Eliminare POST groups/context (activate); GET context rimane.
- leave è solo invitato, cancel solo host prima invio. Revisione obsoleta => revision_conflict; errore permesso => forbidden; pending pagamenti/checkouts => checkout_pending; gruppo diverso operativo => group_conflict (409). Retry identico dopo successo non fallisce per membership rimossa; payload diverso stessa chiave => idempotency_conflict.
- leave restituisce contesto gruppo con exitStatus durante rimborso, vuoto quando completato. cancel ritorna snapshot cancelled con stato rimborsi; context dopo è individuale subito.
- rename per autenticato è forbidden; non cambia account o gruppo. Guest modifica solo se stesso secondo revisioni esistenti.
- Nessun segreto/capability/clientSecret persistito o restituito nei nuovi contratti.
- Composizione ingresso: anteprima non muta membership; conferma trasferisce snapshot originale idempotente; ack solo dopo conferma servizio. Il nome gruppo è nome server, non ricostruito dal nome host.
- Riordino: in presenza di gruppo attivo richiede conferma, aggiunge alle proprie righe esistenti via replaceLines revisionata; senza gruppo usa draft individuale. Non aggiunge righe indisponibili. Pagamenti non risolti bloccano.


- transfer aggiunge una composizione individuale confermata al contributo esistente dell’identità corrente, preservando il contenuto originale nei retry. Vietato su quote bloccate, conflitti o partecipazioni cessate. Riutilizzare una chiave con payload diverso => idempotency_conflict; ripetere un vecchio ingresso dopo uscita => invalid_transition, senza ricreare la membership.
- Un draft locale popolato trovato al login con gruppo account già operativo richiede conferma prima della transfer. Rifiutare conserva la composizione e mostra la riconciliazione, senza rendere utilizzabili due carrelli. Accesso alla gestione del gruppo consente uscita/annullamento espliciti.
- Il controllo individuale è anche nel lock della transazione canonica quote/checkout, con bypass esclusivamente per il GroupCanonicalContext fidato. Il replay idempotente di un ordine già creato resta recuperabile.
