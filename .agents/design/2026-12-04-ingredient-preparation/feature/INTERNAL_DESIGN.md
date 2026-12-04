# Disegno interno
Estendere inventario diff/rebase esistente con preparation normalizzata a in_cooking. Convalidare valori raw prima di coercizione, incluse creazioni e vecchio saveStore. Mappa recipe sul prodotto ordinario e PizzaEntry, copiata nella materializzazione. Preview risolve nomi ingredienti dalla composizione e applica deroga/default, senza mostrare unità o panetti tecnici.
Componente chip condiviso locale al catalogo con freccia/menu e remove distinti; non modificare quantità nelle selezioni modalità.
Suggerimenti: nuovo adapter locale e autosave condiviso per ogni prodotto/menu/sede. Baseline contiene identità e due campi suggerimenti; diff per campo, merge a tre vie, classify error e reconcile. Parent riceve workspace confermato senza rimontare editor attivo a ogni salvataggio.
Checklist: tutti i requisiti 1–7 devono avere implementazione, test e riferimento flusso. Test agent riceve soltanto requisiti e contratto senza disegno interno.
