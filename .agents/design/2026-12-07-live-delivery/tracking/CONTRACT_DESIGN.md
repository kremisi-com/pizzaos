# Contratto del servizio consegne

Tutte le risposte HTTP sono senza cache. Il prefisso è `/v1/pilot`.

- `GET /rider/tracking` restituisce `{ version: string | null, active: { orderId: string, vehicle: "car" | "scooter" | "bike", sequence: number } | null }`. Una versione nulla indica che il rider non ha ancora scritto. La versione cambia solo a selezione, stop o revoca.
- `PUT /rider/tracking` accetta `{ expectedVersion: string | null, version: string, orderId: string, vehicle: "car" | "scooter" | "bike" }` per selezionare, oppure `{ expectedVersion: string | null, version: string, orderId: null }` per interrompere. La nuova versione è un UUID generato dal chiamante. Restituisce lo stato confermato. Una versione attesa superata produce 409. Stop e selezione svuotano la posizione. Una lettura dopo una risposta persa consente di riconoscere la versione confermata.
- `POST /rider/tracking/position` accetta `{ version: string, sequence: number, latitude: number, longitude: number, accuracy: number }`. Con versione e sessione correnti, sequenza positiva crescente e coordinate valide con accuratezza da 0 a 100 metri, restituisce 204. Una versione o sequenza superata produce 409. Un corpo non valido produce 400.
- `GET /orders/:id/tracking` restituisce `{ position: { latitude: number, longitude: number, receivedAt: string, remainingMs: number, vehicle: "car" | "scooter" | "bike" } | null }`. Restituisce 401 senza login e 404 se l'ordine non è leggibile dal chiamante o dalla sede corrente. La lettura non rinnova la scadenza.

Esempio. Selezionare A, pubblicare la sequenza 1 e selezionare B produce posizione nulla per entrambi fino al primo punto di B. Una posizione della versione usata per A o un secondo invio della sequenza 1 di B rimangono senza effetto. La transazione aggiorna anche la revisione `delivery-tracking` per ogni cliente interessato, senza coordinate o identificativi della tappa nel segnale.
