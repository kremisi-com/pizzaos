# Operazioni della sede per T016

Decisioni 12, 14–18 per il pilota reale. Dettaglio di [F11 e F13](customer-ordering-and-payment.md), [F17](group-ordering.md), [F25](customer-profile.md) e [operazioni di sede](operations-and-delivery.md). [Requisiti e contratto](../../design/2026-12-29-t016-operazioni/design.md) · [Procedura e prove esterne mancanti](../../../services/checkout-api/t016-operazioni.md).

## Dati per la cassa

L’operatore abilitato alla sede apre Ordini e seleziona la comanda. Controlla quantità, prezzi unitari comprensivi delle offerte di riga e netti per posizione, anche a prodotto ripetuto. Il riepilogo distingue sconto del piano, coupon, premio e orario flessibile. **Dati per la cassa** mostra creazione ordine, riferimenti di pagamento e rimborso disponibili, netto prodotti, consegna e totale. La creazione non attesta l’orario dell’incasso. Se la ripartizione non identifica la riga, verificarla prima di trascrivere. Aliquote, reparti, richiesta fattura, documenti ed eventuali rettifiche competono al sistema della pizzeria. Nessuna lettura della rubrica fiscale privata del cliente.

- Il totale corrente fa fede anche dopo modifiche. Con carta distinguere base e delta, comprese aggiunte non applicate da riconciliare. I contanti seguono il totale corrente, non la somma delle variazioni storiche. Una cancellazione non richiede un nuovo incasso. L’elettronico esterno delle comande manuali non diventa un pagamento Stripe.
- Nel gruppo leggere quote anticipate, saldo iniziale, pagato prima delle restituzioni, contanti ancora dovuti ed esiti separati. La quota contanti ancora in elaborazione dopo la chiusura richiede verifica, mai un secondo incasso. Una simulazione non prova un incasso. I rimborsi non riscrivono i valori della comanda. Per movimenti incerti rileggere, confrontare con il conto e identificare il tentativo prima di riprovare.
- In Marketing, Piani acquistati, controllare riferimento, formula, prezzo e durata acquistati, periodo, utilizzi ed esiti. La card prepagata è un piano di sconto senza rinnovo, senza portafoglio. La disdetta del rinnovo riguarda l’abbonamento. Offerta pubblicata e conto Stripe della sede idoneo restano necessari per l’acquisto separato. Gli utilizzi pagati rimangono disponibili fino a esaurimento o scadenza, salvo rimborso confermato. Disdetta e cambi di listino non li cancellano. Riconciliare i singoli periodi con Stripe, senza dedurre gli incassi storici dallo stato corrente.

## Confini del pilota

Solo addetti interni o collaboratori diretti abilitati dalla sede. Nessun reclutamento o affidamento automatico a terzi. ChatGPT può consultare il catalogo pubblico. Per preparare il carrello occorre l’autorizzazione esplicita e revocabile del cliente. Conferma e pagamento esclusivamente sul sito della sede. La discovery condivisa con Muse non concede permessi transazionali a ChatGPT. Nessuna importazione di dati personali da XMenu. Il parser analitico esistente accetta soltanto un formato aggregato a campi chiusi, senza attivazione per questa attività.

## Copertura

- Admin, test DOM in [coda e dettaglio](../../../apps/admin/src/test/operational-orders-queue.test.tsx), [gruppi](../../../apps/admin/src/test/shared-group-orders.test.tsx) e [piani](../../../apps/admin/src/test/sales-memberships.test.tsx).
- Checkout API, [piani](../../../services/checkout-api/src/customer-memberships.acceptance.test.ts), [autorizzazione e revoca](../../../services/checkout-api/src/mcp-oauth.contract.test.ts), [separazione ChatGPT e Muse](../../../services/checkout-api/src/mcp/customer/transactions.contract.test.ts), [rider](../../../services/checkout-api/src/delivery/delivery-service.test.ts) e [aggregati](../../../services/checkout-api/src/analytics-warehouse/xmenu-import.test.ts).
- Verifiche locali distinte da CI, rilascio, collaudo con conto della sede e prova di emissione sul registratore. Nessun nuovo strumento MCP per i dati di cassa.
