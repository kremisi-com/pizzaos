# Requisiti approvati

La scelta flessibile conserva due identificativi di finestre consecutive nello stesso giorno e senza pause. La verifica sceglie la prima finestra disponibile della coppia e ne espone gli estremi canonici. Esempio: 12–12:30 e 12:30–13 diventano 12–13 nel selettore; con primo slot pieno e secondo libero, la verifica restituisce 12:30–13. Non si aggiungono posti; checkout e conflitti restano atomici. Una coppia non valida o completamente esaurita non produce preventivo né sconto.

Il 3% è calcolato sul netto prodotti dopo coupon/premi, senza consegna e con arrotondamento ai centesimi per difetto come le percentuali esistenti. Esempio 1600 prodotti e 300 consegna -> sconto 48, totale 1852. Dopo un coupon del 10%, il residuo prodotti 1440 riceve 43 centesimi di sconto. La verifica e l'ordine conservano sconto e orario; cambiamenti di disponibilità/prezzo richiedono nuova conferma. Nessuna nuova applicazione dello sconto sulle aggiunte successive.

Le quote gruppo già pagate restano bloccate; solo i prodotti non pagati ricevono benefici. Un gruppo con 800 già pagati e 800 residui riceve 24 centesimi di sconto flessibile, totale prodotti 1576. Carta/contanti, retry idempotente e fingerprint mantengono le garanzie correnti.

Il draft e il tentativo originale conservano entrambi gli ID, senza un importo fidato. Ricaricamento e copia del carrello non perdono la scelta. ASAP e singolo non ricevono lo sconto flessibile.
