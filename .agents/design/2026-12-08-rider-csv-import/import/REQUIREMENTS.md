# Importazione

- L'operatore apre «Importa CSV» e seleziona un file. Un file valido sostituisce tutte le tappe precedenti e conserva ora, pizzeria, posizione e parametri del giro.
- Ogni riga mantiene identificativo, coordinate e fascia. Lo stato iniziale è «Da ritirare». L'eventuale orario di ricezione è informativo.
- Il file è UTF-8, con un ordine per riga. Il formato accetta virgola o punto e virgola, intestazioni riordinabili, celle tra virgolette, righe vuote e BOM. Le coordinate con virgola decimale sono ammesse se il separatore del CSV le lascia nella stessa cella.
- Il CSV di esempio può contenere colonne descrittive aggiuntive, ignorate dal tester. Le fasce importate sono gli orari del file, anche per riprodurre scenari di sovraccarico.
- File vuoto, formato irregolare, orari o coordinate non validi e ID duplicati restituiscono un messaggio e conservano lo scenario. Una lettura superata da una nuova selezione o dal ripristino non applica risultati tardivi.
- Dopo l'importazione l'operatore può modificare, rimuovere o aggiungere tappe. Nuove tappe hanno ID distinti. «Ripristina esempio» riapre l'esempio.
