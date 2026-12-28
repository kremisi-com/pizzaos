# PC Andrea · F26

## Requisiti e accettazione indipendente

Critico per autorizzazioni, persistenza, concorrenza ed effetto sul PC reale.
Tutti i giorni in Italia, anche a sessione bloccata. Risveglio S4 alle 08:00,
veglia continua fino alle 23:00. Primo tentativo alle 23:00, poi ogni 15 minuti
fino alle 07:00 incluse. A 29 minuti e 59 secondi nessun tentativo. Dopo 30 minuti,
in assenza di finestre personali anche minimizzate, con Codex inattivo e coda
libera, attendere 60 secondi effettivi. Annulla sul desktop o Mantieni acceso
stanotte nel SuperAdmin, anche da un altro dispositivo. Nuovo input, finestra,
lavoro, perdita di rete, timer non affidabile o stato incerto impediscono S4.
Il PIN resta attivo. Nessuna chiusura di programmi, nessun accesso automatico.
Verificare separatamente il risveglio fisico e il ciclo giornaliero dopo l'installazione.

## Contratto

GET e POST /v1/pilot/restaurant-onboarding/platform/agents/power esclusivi del
superadmin abilitato agli agenti sul pilota. Stato corrente con programma,
revisione, notte (data italiana del prossimo risveglio), deroga, ora server,
ultimo contatto confermato e presenza di incarichi. Modifica esplicita con
expected completo e patch dei soli campi cambiati oppure deroga per una notte
precisa. Omissione conserva, null vietato. Scritture indipendenti convivono.
Conflitto sullo stesso campo o notte scaduta rifiuta l'intera modifica.
Solo il publisher privato sul pilota può trasmettere via agents_power lo stato
tipizzato con orario e revisione osservata, senza testo libero né comandi.
Verificare mandato e coda nella transazione di ogni operazione. Contatti tardivi
non sostituiscono stati recenti. Nessun aggiornamento implicito della configurazione
dal dispositivo. Il salvataggio server non dimostra l'applicazione sul PC.
Una conferma fresca dopo il preavviso precede la decisione locale, oltre tale
istante non è possibile revocare un'ibernazione già avviata.

## Disegno interno e recupero

Una riga PostgreSQL aggiornata sotto il lock transazionale del coordinatore.
Il pannello tiene separati bozza, base e telemetria, ignora risposte superate,
rilegge prima di riprovare esiti incerti e conserva conflitti fino a scelta
esplicita. Il controllo locale usa il publisher Windows esistente, una sola
istanza e un timer assoluto da ricalcolare dopo il risveglio. In assenza
di conferma resta sveglio. La deroga scade al risveglio. Nessun segreto,
contenuto delle finestre o conversazione è parte del contratto.
