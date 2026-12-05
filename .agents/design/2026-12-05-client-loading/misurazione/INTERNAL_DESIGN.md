# Disegno interno: misurazione

Usare il fixture delle suite operative, intercettazioni Playwright e Promise differite nei contratti React. Registrare network e milestone del task con clock monotono. Introdurre eventuali mark locali nella composizione senza contenuti personali; non scegliere un nuovo provider di telemetria.

Eseguire build produzione in directory isolata e catturare initiator e dipendenze. Confrontare prima/dopo nello stesso harness. Separare le richieste iniziali realtime e i segnali dovuti a modifiche vere. La correlazione tramite request-id non aggiunge una misura DB: per quella occorre un successivo intervento del servizio, se necessario.

Il report iniziale sarà la baseline del working tree presente, non attribuito impropriamente alla sola HEAD. Rileggere stato repository prima e dopo ogni esecuzione futura; i build possono generare file, da non confondere con modifiche dell'utente.

Checklist: R1 campioni/classi; R2 milestone per dipendenza; R3 livelli separati; R4 conteggi completi; R5 statistiche e sanitizzazione; R6 fixture controllabile e nessuna mutazione di prodotto.
