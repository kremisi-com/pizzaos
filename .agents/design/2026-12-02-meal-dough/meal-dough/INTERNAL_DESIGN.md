# Implementazione

- Conservare la proiezione pizza pubblicata; ricavare le differenze dai prezzi relativi delle opzioni (lo standard comune si annulla).
- Nel resolver figlio mantenere gratuiti base e formato, applicare soltanto il supplemento dell'impasto, sostituire la selezione automatica quando esplicita. Sommare il supplemento alla variazione alternativa per unità e moltiplicare per quantità.
- Gli helper di disponibilità esplorano alternative senza cambiare selezioni. Il solver scorte raggruppa le varianti impasto per prodotto: varianti diverse non aumentano il numero di alternative uniche e ripetizioni di uno stesso prodotto usano una sola ricetta condivisa.
- La scheda figlia mantiene una preparazione locale. Nuove scelte fissano il riferimento incluso se disponibile; quando manca, si conserva una scelta incompleta correggibile attraverso personalizza scelta. Il modello preview deve conservare i supplementi e separare il prezzo figlio dal prezzo completo.
- Aggiornare i punti di copia/canonicalizzazione delle scelte per non perdere doughOptionId e includerlo nell'identità della riga.
- Checklist: supplementi e snapshot; scorte; persistenza; recupero; annullamento; non-pizze e contenuti fissi; verifiche locali e documentazione.
