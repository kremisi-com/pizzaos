# Disegno interno

App composition inietta OrderPushApi. Preparare service worker e chiave prima del gesto. RequestPermission come prima operazione sincrona nel click; subscribe dopo granted. Feature condivisa e callback indipendenti da checkout. sessionStorage marcatore per ordine; fallback memoria. iOS recovery tramite pagina Ordini.

Backend usa snapshot opzionale JSONB: migrazione additiva logica di snapshot, nessuna nuova tabella richiesta. Repository decorato prima della composizione email/gruppo; compara snapshot prima/dopo e aggiunge eventi solo per iscrizioni presenti prima della transizione. Stessa transazione. Runtime job planner include code per iscrizione, backoff persistito. Lease compare token in finalize; provider at least once, tag notifica stabile. Web push usa libreria standard e VAPID environment server. SessionId è hash del token Auth.js estratto esclusivamente dal server; controllo sessioni DB per hash in worker, logout invalida immediatamente le iscrizioni della sessione.

Checklist: invito solo submission; retry nativo sicuro; Home iOS; no segreti browser; isolamento account/origine/sede; deduplica; nessun replay; logout; invio fuori lock; deadline sender; code indipendenti; no marketing; diagnostica sanitizzata.
