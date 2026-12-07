# Requisiti della condivisione

- Un account rider autenticato può selezionare una sola tappa fra i propri ordini a domicilio in consegna, senza problemi aperti. Il servizio ricontrolla sessione, assegnazione e stato durante ciascuna scrittura.
- Se due schede selezionano una tappa dalla stessa versione, solo una riesce. Passando da A a B il cliente di A perde la posizione e quello di B aspetta un nuovo punto. Nessun callback tardivo della tappa A ripristina la posizione.
- Il cliente autenticato vede solo la posizione della propria consegna nella sede autorizzata. Per un ordine di gruppo la lettura spetta all'organizzatore. Una posizione scade dopo 45 secondi. Il ritiro e le consegne non attive hanno posizione indisponibile.
- Il completamento, l'annullamento, il problema, la riassegnazione, la disattivazione del rider e il logout revocano la posizione. Un rollback conserva l'ultimo stato confermato e non invia revisioni. Non si conserva una sequenza storica di coordinate.
