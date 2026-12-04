# Grafica foto prodotto admin

Andrea approva il mockup il 4 dicembre 2026 e chiede di omettere la frase «Scegli se usarla come foto del prodotto».

La card riusata da prodotti e gusti pizza mostra una foto quadrata e comandi di generazione/caricamento sotto. Un risultato diverso dalla foto della bozza mostra invece anteprima, Usa questa immagine e Rigenera. Dopo l'applicazione ritorna ai comandi ordinari. Rigenera apre la configurazione senza avviare subito un consumo. Il generatore senza card espone Vedi immagine generata quando pertinente. Formati, provider, autorizzazioni e scritture passano dai contratti già esistenti; nessuna modifica backend o nuova migrazione.

## Verifica locale

- Lint, typecheck e build admin superati.
- Suite admin: 451 test passati e un test fermato sul vecchio nome accessibile Foto. Aggiornato il selettore a Carica foto del prodotto; riesecuzione degli 8 test della suite pizza superata. Successiva verifica mirata: 26 test passati (generazione, foto, editor pizza), inclusi proposta inline e ritorno allo stato applicato.
- Browser: un percorso completo su desktop 1440 e mobile 390, generazione simulata, reload e recupero inline, conferma tramite servizio reale della fixture, controllo pubblicato invariato e soli riferimenti foto modificati. Rigenera apre il modal senza nuovi avvii, la chiusura restituisce il focus. Screenshot locali ispezionati.
- Il primo percorso browser ha rilevato un problema del layout grid con la foto quadrata nel pannello scorrevole; corretto usando un contenitore flex che conserva l'altezza del media. Il percorso finale passa senza forzare clic o nascondere la foto. Sistemata anche la specificità del controllo upload rispetto agli stili generali dei form.

Nessuna nuova chiamata OpenAI reale o modifica del menu online in questa verifica. Le prove cloud precedenti restano riferite alla loro versione. Il mockup raster è un riferimento visivo; la UI è realizzata con componenti e CSS, senza inserirlo come asset di pagina.

## Rilascio osservato

Il 4 dicembre 2026 il commit `5054d3048baf18757f8cd458354cad5a60732fc6` risulta Ready nel deployment admin `dpl_HDejV7bVAJQSENGrEM9G8k3QpqT2`; la rilettura dell'alias `admin.pizzaos.app` conferma deployment e SHA, con rider sullo stesso rilascio. È una verifica di distribuzione, non una nuova prova UI autenticata o una nuova generazione OpenAI cloud. La successiva registrazione documentale non cambia il codice del runtime.
