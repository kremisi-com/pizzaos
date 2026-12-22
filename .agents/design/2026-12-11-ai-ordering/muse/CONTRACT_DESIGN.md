# Contratto cliente

Checkout API su /mcp/customer. Nessun identificativo cliente da input. Sedi ammesse dal pilota, proprietà dell'ordine e concessione OAuth necessarie anche alla ripresa. Ogni strumento ha uno scope minimo. I token restano legati a risorsa, client e sessione attiva. Le richieste Muse possono ottenere solo l'intersezione fra permessi richiesti e selezionati. Un consenso indipendente non amplia il precedente. Solo il MCP cliente del pilota test accetta il documento pubblico e il callback esatti di Muse. Le autorizzazioni non sono trasferibili a Dot o al server operatore. Il catalogo degli strumenti comprende i metodi protetti per consentire la scoperta prima del consenso. L’esecuzione verifica il permesso di ciascuna azione.

| Operazione | Precondizioni e unità atomica |
| --- | --- |
| search_stores, get_menu | Catalogo pubblico della sede ordinabile |
| prepare_cart, get_cart | pizzaos:cart:prepare. Salvataggio immutabile per cliente e requestId, lettura per cliente, sede e ID entro 24 ore |
| search_delivery_addresses, quote_order | Preparazione, indirizzo del provider per consegna, verifica di condizioni e totale sul servizio. Nessun impegno |
| confirm_order | pizzaos:orders:create e approvazione singola dell'intero preventivo. In transazione ricontrollare condizioni, contatto, identità, gruppo, disponibilità e impronta prima di associare chiave, riserve e ordine. Incasso successivo idempotente sul conto originale |
| get_checkout_status, get_order, list_orders | pizzaos:orders:read. Lettura passiva per titolare, distinguere stato del pagamento, invio, accettazione e rimborso |
| quote_order_additions, add_order_items | pizzaos:orders:update. Delta e nuove righe soggetti ad approvazione singola. Validare stato e prezzo e riservare atomicamente con chiave della modifica. Applicare una sola volta dopo regolamento |
| cancel_order | pizzaos:orders:cancel e approvazione puntuale. Verificare titolare e revisione con transizione cliente in attesa di accettazione o di risposta, rilasciare le riserve e riconciliare il rimborso tramite servizio |

I comandi sono completi. Rifiutare null, proprietà sconosciute e chiavi riutilizzate per input diverso. Ignorare l'ordine delle proprietà mantenendo la sequenza delle righe. Le opzioni omesse non sostituiscono campi indipendenti. A cambiamenti delle condizioni chiedere nuova approvazione. Dopo timeout rileggere il tentativo prima di un retry con la stessa chiave. Doppio invio e riconnessione recuperano il risultato originario. Nessuna cancellazione della bozza per una risposta incerta. Rifiutare azioni su contesto cambiato, ignorare risposte tardive di un altro account o sede. La sola lettura non avvia azioni provider. Eventuali interazioni ospitate usano login e autorizzazioni del cliente.
