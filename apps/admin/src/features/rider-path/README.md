# Calcolo del percorso rider

Modulo puro condiviso dall'area rider e dal [tester admin](../rider-path-tester/README.md). Riceve tappe nell'ordine di base e un'eventuale posizione del rider, restituisce ordine suggerito, tratte e distanze. Entrambi usano la distanza di Haversine e il calcolo temporizzato.

Il giro operativo preserva il prefisso delle consegne in corso. Quando le tappe pronte hanno fasce promesse complete, riduce prima il numero di ritardi, poi i minuti di ritardo e infine la distanza. Tiene conto dell'attesa per l'inizio della fascia con stime di 15 km/h effettivi in linea d'aria e 3 minuti a consegna. Per un gruppo senza fasce complete tra le tappe pronte, il criterio di distanza trova il minimo fino a 14 tappe e usa vicino più prossimo con 2-opt limitato per code più grandi.

[Flusso proprietario](../../../../../.agents/product-definition/flows/operations-and-delivery.md) · [Contratto del giro operativo](../../test/rider-operational-route.contract.test.ts) · [Contratto del calcolo per distanza](../../test/rider-path.contract.test.ts)
