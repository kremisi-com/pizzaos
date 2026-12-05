# Requisiti osservabili: letture coordinate

R1. Shell, schermata e tema che richiedono la stessa risorsa nella stessa generazione ricevono lo stesso risultato con una sola richiesta in volo. Errori non restano memorizzati come un successo e un retry esplicito può recuperare.

R2. Con sede validata e sessione rallentata, il catalogo parte senza attendere la sessione. Con contesto rallentato, non compare un carrello individuale utilizzabile prima di sapere se è condiviso; il lavoro indipendente può proseguire.

R3. Menu/carrello non attendono lo storico. Il checkout non permette un nuovo invio prima dei controlli autorevoli su sessione, contesto, catalogo, storico/tentativi e contatto. Le letture possono essere parallele, le precondizioni restano.

R4. La selezione della sede conserva le regole del flusso attuale e il vincolo dell'host. Draft valido, hint, query, storefront e cambio da selettore devono essere coperti. Divergenze tra proprietari attuali non autorizzano a scegliere nuove precedenze: documentare il caso e chiedere ad Andrea prima della parte dipendente.

R5. L'identità ricevuta dal server può evitare attese per il tema, ma non vale come catalogo completo né autorizzazione al carrello. Se il catalogo fallisce, il draft è conservato.

R6. Demo e operativo restano distinti; nessun consumer importa internals di feature sorelle o del servizio. Vista `all` e adapter dei test restano utilizzabili tramite il port pubblico.

Esempi di accettazione: con due consumer catalogo simultanei il conteggio è uno; con catalogo sospeso il carrello non mostra prodotti rimossi; con gruppo attivo la prima schermata operativa usa il gruppo giusto.
