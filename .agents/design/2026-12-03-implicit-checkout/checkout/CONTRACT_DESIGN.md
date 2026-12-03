# Contratti pubblici

Nessuna modifica ai port IndividualApi e GroupOrderingApi: quote continua a restituire riepilogo e fingerprint; checkout riceve il fingerprint appena controllato, identità, contatti e chiave idempotente. Il gruppo conserva revisione e fulfillment canonici.

Esempi: totale mostrato 1600 e nuovo preventivo 1600 -> invio nello stesso clic. Totale mostrato 1600 e nuovo preventivo 1700 oppure 1500 -> nessun checkout, riepilogo aggiornato e nuova conferma richiesta. slot_unavailable -> nessun checkout, scelta da correggere. Esito checkout incerto -> recupero della richiesta originale.

Le componenti restano interne alle feature. Le suite esercitano i port pubblici tramite le schermate, senza vincolare la struttura interna.
