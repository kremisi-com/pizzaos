# Requisiti
1. Imposta ordine extra nel Magazzino apre un dialog con tutti e soli ingredienti Possibile extra, anche con scorta zero/prezzo o dose assenti; i filtri del magazzino non limitano la lista.
2. Trascinare Olive sopra Mozzarella aggiorna ordine visualizzato e salva automaticamente con saveStore. Comandi Sposta su/giù consentono lo stesso da tastiera; estremi disabilitati. Chiudi/Escape restituiscono focus al pulsante. Nessuna modifica se aperto/chiuso senza riordinare.
3. L'ordine salvato sopravvive a ricaricamento e modifiche a prezzo/dose; non cambia sequenza ingredienti, nomi, ricette, scorte o prezzi. Errori/conflitti seguono autosalvataggio esistente.
4. Il catalogo pubblico Pizza e Panino rispetta questo ordine. Ingredienti senza posizione seguono quelli ordinati; parità/assenza usa ID crescente stabile. Cambiare solo ordine non cambia ID delle opzioni, prezzi, ricette né selezioni.
5. API ammette ordine opzionale intero non negativo, rifiuta negativo/frazione/null/stringa senza scritture.
6. Nessun extra: elenco vuoto informativo, nessun salvataggio.
