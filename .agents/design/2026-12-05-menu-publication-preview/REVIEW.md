# Riesame dell’anteprima di pubblicazione

Correzione approvata da Andrea e limitata al servizio proprietario. La simulazione dell’impatto usa una copia della bozza sincronizzata con gli extra correnti, prima delle validazioni di pubblicazione. Non salva o pubblica; la scrittura finale mantiene la transazione, i permessi e tutte le revisioni esistenti. Nessuna modifica di schema o nuova migrazione.

La regressione browser è stata riprodotta anche sul commit baseline `2f0fe6e37e7577a4d896a3c905edd9909c4d356b`: il blocco non era introdotto dal coordinatore client. I dieci nuovi test indipendenti sono stati scritti sul contratto pubblico; tre fallivano prima della correzione, dieci passano dopo. Verificano prezzi correnti, dose nulla, allergeni, zero valido, prezzo mancante rifiutato, immutabilità dell’intero repository, permessi, revisione superata e pubblicazione diretta ancora bloccata senza salvataggio esplicito.

La verifica globale locale è riuscita: 3.591 casi unitari/contrattuali, lint/tipi/build di tutti i dodici workspace, architettura e 148 scenari browser. Passano sia i 42 casi menu-ordering sia il caso dedicato menu-publication con Annulla/conferma. Le prove online saranno registrate separatamente dopo la pipeline standard; i test con fixture non sono prove di una pubblicazione menu reale online.
