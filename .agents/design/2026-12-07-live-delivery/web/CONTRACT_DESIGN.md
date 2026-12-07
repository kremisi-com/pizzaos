# Contratti web

La composizione rider fornisce il port di condivisione separato dalle transizioni degli ordini. La composizione cliente fornisce al dettaglio una lettura per ordine e una revisione per il tracciamento. I due port sono pubblicati da `@pizzaos/domain` e seguono il [contratto HTTP](../tracking/CONTRACT_DESIGN.md).

Un campione è acquisito soltanto con pagina visibile e tappa confermata. La sospensione e la perdita di accesso impediscono la pubblicazione tardiva. Il dettaglio invalida la posizione alla notifica live, al recupero di connessione e alla scadenza. Nessun dato GPS o di routing è conservato in storage browser.
