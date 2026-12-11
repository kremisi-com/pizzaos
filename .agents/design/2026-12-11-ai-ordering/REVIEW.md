# Riesame dell'avvio ordine con Dot

L'implementazione segue la [decisione di prodotto](../../product-definition/decisions.md#ordini-avviati-con-dot) e il [contratto](customer-ordering/CONTRACT_DESIGN.md). Checkout API salva una bozza privata e restituisce il subtotale dei prodotti. Il Client mantiene ritiro o consegna e ricalcola il checkout ordinario. Il rilascio pilota abilita tutte le sedi pubblicate e ordinabili con sottodominio assegnato.

I test indipendenti coprono HTTP MCP, bozza PostgreSQL e preview cliente. La prova della consegna ha individuato la precondizione indirizzo del preventivo individuale. Il servizio applica il prezzo prodotti prima dell'indirizzo e conserva la consegna nella bozza. La suite OAuth prova il consenso di un cliente privo di accesso Admin e il rifiuto del suo gettone da parte del server operatore. Il browser attraversa il proxy sul dominio della sede per entrambi i modi e verifica il ritorno all'accesso e l'isolamento tra account.

Verificati migrazione e contratto PostgreSQL 18, contratti MCP, controllo copertura, lint, typecheck, confini architetturali e build. La prova browser usa sessioni di fixture e si ferma prima dell'invio dell'ordine. La connessione Dot e la conclusione di un ordine di prova sul sito richiedono un collaudo sul pilota abilitato. [Attivazione](../../../services/checkout-api/mcp-pilot.md#ordini-avviati-con-dot).
