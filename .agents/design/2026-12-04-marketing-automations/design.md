# Automazioni coupon e orari promozionali

Approvato da Andrea in chat il 4 dicembre 2026. Si usano esclusivamente i coupon di Coupon e fedeltà, non le offerte store-promotions sviluppate separatamente. Nessun deploy implicito.

## Decisioni

Inattività: per sede, soglia 30/60/90 giorni di calendario locale dall'ultimo ordine completato; includere già inattivi, escludere chi non ha completamenti. Un beneficio personale per periodo di inattività; nuovo completamento prima del claim annulla la pendente e resetta il periodo. Titolo/testo, coupon modello, durata in giorni e orario configurabili. Email poi push, rispettando consensi; nessun fallback su esito incerto.

Dopo ordine: coupon personale opzionale soltanto nella richiesta recensione esistente, mantenendo consenso email, giorno successivo e cooldown 180 giorni. Interruttore distinto da quello recensioni. Coupon non subordinato alla recensione. Modello invalido: recensione senza coupon; inattività ritenta alla scansione successiva senza messaggio. Coupon derivati a uso singolo, durata iniziale 14 giorni configurabile, condizioni economiche correnti al momento dell'assegnazione; modello attivo e temporalmente valido, visibilità pubblica irrilevante. Assegnazioni già confermate immutabili.

Orari distinti per inattività, compleanno e recensione, inizialmente 10:00 nel fuso sede. Compleanno assegna subito, notifica al prossimo orario utile dentro la finestra. Campagne manuali mantengono data/ora. Modifiche e disattivazioni riguardano nuove programmazioni; pendenti mantengono configurazione e orario, ricontrollando consenso/idoneità e condizioni correnti del modello. Automazioni indipendenti, cumulabilità checkout invariata. Esiti incerti riconciliati prima del retry; provider fuori dai lock.

## Ownership e consegna

customer-engagement possiede configurazioni, calendario e consegne; promotions possiede assegnazione coupon e checkout; dominio espone contratti, admin riusa autosave. Requisiti e contratti precedono implementazione e test indipendenti. Aggiornare flusso corrente, decisioni, inventario/roadmap ove necessario, README e REVIEW con prove effettive. Commit/push dei soli cambiamenti di questo lavoro, preservando modifiche concorrenti. Nessuna prova online implicita.
