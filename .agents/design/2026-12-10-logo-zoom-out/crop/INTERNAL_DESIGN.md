# Disegno interno

- Le superfici condividono la geometria di presentazione da `@pizzaos/ui`. Sotto 1 il riquadro dimensiona l'immagine a copertura per le proporzioni originali e applica il fattore di zoom al rettangolo completo. Le percentuali di allineamento e traslazione collocano il rettangolo su entrambi gli assi. A partire da 1 si conserva la resa precedente.
- Il trascinamento converte i delta in posizione normalizzata dividendo per lo spazio con segno tra riquadro e immagine. L'editor mostra il motivo diagonale dietro l'immagine e applica il colore solido al rettangolo del file, così la trasparenza resta uniforme.
- Usare i test del Profilo, del servizio e del browser per verificare minimo, salvataggio/rilettura, ripristino, annullamento, trascinamento, resa pubblica e compatibilità con i ritagli precedenti.
