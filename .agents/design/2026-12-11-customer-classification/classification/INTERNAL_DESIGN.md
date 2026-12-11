# Implementazione

- Riutilizzare l'aggregato canonico per sede e il modello di selezioni PostgreSQL. Caricare classificazione e menu nelle transazioni di ammissione, usare lock condiviso per i lettori e lock esclusivo per gli aggiornamenti della classificazione. Conservare il controllo di accesso per sede sotto lock.
- Usare l'editor autosave per le regole cliente e precondizioni per i singoli tag. I filtri di campagna costruiscono la selezione esplicita già gestita dal servizio.
- Proiettare il catalogo prima di esporre prodotti, dati di composizione, abbinamenti o foto. Controllare i riferimenti di Box/Menu alla pubblicazione e le promozioni con le verifiche di pubblicazione già presenti. Riapplicare l'accesso a preventivi e nuove ammissioni, dopo il recupero idempotente.
- Verificare isolamento della sede, concorrenza per campo, differenze ospite/account, richiesta obsoleta al checkout, recupero e assenza di invio senza consenso.
