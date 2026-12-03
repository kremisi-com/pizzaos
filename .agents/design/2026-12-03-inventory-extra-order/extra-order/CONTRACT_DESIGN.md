# Contratti
IndividualIngredient.extra aggiunge order?: number; indice intero non negativo, omissione = dopo gli elementi ordinati, parità con ID crescente. saveStore persiste il campo con revisione esistente; validazione servizio e HTTP rifiutano dati invalidi.

StoreConfiguration mantiene props pubbliche: section inventory rende Imposta ordine extra e dialog nativo denominato Imposta ordine extra. Lista ordinata accessibile, righe con nomi ingredienti e pulsanti accessibili Sposta su NOME / Sposta giù NOME; dragStart riga e drop sulla riga destinazione spostano l'origine all'indice di destinazione. Ogni spostamento salva un nuovo IndividualStore, assegnando extra.order da 0 a n-1 ai soli extra abilitati.

Le funzioni pubbliche esistenti syncPizzaInventory(draft, ingredients) e materializeSandwich(product, ingredients) producono gruppi Extra con optionIds nello stesso ordine configurato e mantengono le identità.
