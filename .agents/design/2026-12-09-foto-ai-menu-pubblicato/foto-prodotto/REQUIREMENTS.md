# Requisiti

- In Admin, aprendo un prodotto del menu pubblicato, l'operatore vede **Genera con AI**. Può usare i dati salvati o una foto e ritrovare la richiesta quando riapre il prodotto.
- Finché l'operatore guarda o chiude l'anteprima, la foto pubblica e le bozze restano uguali. Esempio: foto A online, risultato B pronto, la pagina cliente serve ancora A.
- Dopo **Usa questa immagine**, B diventa pubblica per quel prodotto. Il successo compare solo dopo conferma autorevole e con l'editor coerente. Gli ordini restano attivi e prodotti, prezzi, promozioni e altre modifiche indipendenti sono conservati.
- Se nel frattempo un altro operatore sostituisce A con C, una conferma già avviata su A non sovrascrive C. Una conferma su un prodotto rimosso o una pubblicazione sostituita fallisce senza effetti. La sessione conserva l'anteprima e propone la rilettura; una chiusura o un cambio prodotto/sede non trasferiscono l'esito al prodotto nuovo.
- Una risposta incerta viene riletta prima del retry. Se B è già online si conferma l'esito senza scrivere di nuovo. Una lettura tardiva non rimpiazza una modifica locale. Le bozze e le promozioni mantengono il comportamento precedente.
