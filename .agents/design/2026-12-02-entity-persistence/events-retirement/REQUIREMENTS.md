# Ritiro contratto eventi residuo

Andrea autorizza il ritiro se non ci sono consumer runtime. L'inventario ha trovato implementazioni adapter client/admin ma nessuna chiamata runtime. La UI usa già Neon Realtime; non aggiungere polling/SSE o altri trasporti.

- GET /v1/pilot/events non espone più uno stream storico, neppure con sessione valida: risorsa non trovata404.
- IndividualApi e OrderingService non dichiarano più events; adapter, fixture e chiamanti restano compilabili.
- Non si generano nuovi eventi/cursori globali durante transizioni ordine, gruppo, catalogo o rider.
- Le revisioni delle entità e i segnali Neon restano funzionanti; note, scorte, pagamenti, rimborsi e autorizzazioni non cambiano.
- I campi storici events/cursor dello snapshot non vengono cancellati dal database online come effetto implicito del ritiro. La conversione finale li inventaria come dati legacy congelati, non come nuova fonte autorevole.
- I test di economia e isolamento non vengono rimossi per nascondere regressioni: eventuali asserzioni events vengono sostituite da verifiche equivalenti sullo stato canonico/revisione pertinente, o lasciate al test specifico della persistenza legacy.
