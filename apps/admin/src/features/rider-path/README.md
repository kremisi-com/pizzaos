# Calcolo del percorso rider

Modulo puro condiviso dall'area rider e dal [tester admin](../rider-path-tester/README.md). Riceve tappe nell'ordine di base e un'eventuale posizione del rider, restituisce ordine suggerito, tratte e distanze. Usa la distanza di Haversine in un giro aperto con prefisso delle consegne in corso. Trova il minimo fino a 14 tappe da ordinare e usa vicino più prossimo con 2-opt limitato per code più grandi.

[Flusso proprietario](../../../../../.agents/product-definition/flows/operations-and-delivery.md) · [Test di contratto](../../test/rider-path.contract.test.ts)
