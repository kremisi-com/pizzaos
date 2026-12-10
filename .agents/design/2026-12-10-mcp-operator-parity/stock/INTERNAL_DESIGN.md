# Implementazione Magazzino

Il tool costruisce un update con la sola coppia `changes.stock` e un elenco creazioni vuoto, quindi invoca `service.inventory.save`. Il repository seleziona e blocca le risorse come per il pannello. Il tool legge la scorta dall'oggetto restituito dalla scrittura. Il registro conserva l'autorizzazione operatore per sede. La disponibilità con ordini aperti viene dichiarata per operazione e condivisa con le eccezioni esistenti, senza ampliare le altre scritture.

Per la tracciabilità si usa il request ID server e si registra l'esito applicativo in un log strutturato, con sede, ingrediente e ID interno operatore, senza token, email o payload. La scrittura condizionale e la rilettura riusano lo stato canonico. Un esito confermato nel log è successivo al commit; il log non è una ricevuta transazionale.

Verifiche richieste: tool nel catalogo, apertura ordini, separazione sedi, ruoli, input, riserve, conflitti, risposta persa, lettura, contratto MCP e gate di copertura.
