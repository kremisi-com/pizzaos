# Conferma dell'invio

`OrderConfirmation` presenta una pagina dedicata dopo la submission autorevole, nello stesso percorso checkout: sostituisce form, riepilogo, carrello vuoto e avvisi duplicati. Individuale e invio finale del gruppo condividono la presentazione; pagamenti pendenti, anticipi e invii falliti conservano i propri recuperi.

Il riferimento ordine proviene dal servizio. **Segui l'ordine** apre il dettaglio in `/ordina/ordini`; **Menu** torna al menu operativo. Il messaggio di attesa compare soltanto finché l'ordine risulta in attesa di accettazione. La pagina non certifica l'accettazione e non introduce un secondo stato ordine. Reload mantiene il comportamento di recupero e lo storico esistenti, senza salvare una conferma locale.

Il titolo riceve il focus. La navigazione e il footer restano quelli dell'app. L'eventuale invito notifiche è posseduto dalla feature `order-push` e si apre come dialogo modale sopra l'interfaccia.

Verificato localmente: 452 test client, lint, typecheck, build e controllo architettura; 3 prove browser checkout e 4 push, inclusi invio finale gruppo, consenso solo dal clic, Escape e ritorno del focus. Una prova aggiuntiva verifica il modale su viewport 390×360 e i comandi raggiungibili nel pannello scorrevole. Nessuna nuova prova online o su dispositivi fisici.
