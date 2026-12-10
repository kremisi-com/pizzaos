# Requisiti

- Un operatore della sede sospesa può aggiornare insieme zone di consegna e calendario settimanale con capacità. Un salvataggio senza un campo lo conserva. `deliveryBands: []` rimuove le zone. Il calendario richiede sette giorni, ciascuno con l’elenco ordinato delle sue finestre. Sovrapposizioni e revisioni superate sono rifiutate.
- Un operatore può aprire la sede nel solo ambiente autorevole test dopo la verifica anonima con ordini sospesi. La scrittura di un’unica configurazione deve verificare permessi, revisione, identità del menu e disponibilità di almeno una fascia. Un conflitto di configurazione o pubblicazione richiede rilettura. Alla risposta incerta si rilegge la sede prima di ritentare.
- Dopo l’apertura il sito deve confermare anonimamente sede, menu, banner e almeno una fascia prenotabile. La verifica originale continua a richiedere ordini sospesi. La prova API rimane distinta dalla verifica visiva.
