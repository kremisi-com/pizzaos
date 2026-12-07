# Contratto pubblico

Lettura operatore `GET /v1/pilot/orders/:id/dispatch-options`, senza cache. Solo ordini a domicilio della sede autorizzata. Stati diversi da Pronto restano leggibili per riconciliazione. DTO definito in [contract.d.ts](contract.d.ts).

Conferma attraverso `POST /v1/pilot/orders/:id/actions`. Il body è `{ action: "dispatch", riderId, expectedAssignment }`. Entrambi i campi sono obbligatori: `riderId: null` significa partenza manuale, `expectedAssignment: null` indica assenza di assegnazione alla lettura. Una scelta mancante è input invalido. Un'assegnazione mutata restituisce `revision_conflict`. Uno stato diverso da Pronto restituisce `invalid_transition`. Il successo restituisce l'ordine canonico e aggiorna in un solo commit lo stato, l'assegnazione e le relative revisioni. Le route rider dedicate non prendono scelte di assegnazione.

Esempi: da Pronto e non assegnato, scegliere A salva In consegna/A. Da Pronto e assegnato ad A, scegliere Senza rider con l'assegnazione A attesa salva In consegna/senza assegnazione. Se A è stato sostituito da B nel frattempo, il comando lascia B e lo stato corrente.
