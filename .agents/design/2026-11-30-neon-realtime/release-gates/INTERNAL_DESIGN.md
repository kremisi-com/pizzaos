# Disegno interno

Selezione testMatch esplicita. Runner Node con spawn senza shell, array argv, sequenza e codici di uscita. DB gate controlla variabile dedicata senza stamparla. README e decisioni aggiornati bottom-up. Checklist: server/suite coerenti, nessuno skip silenzioso, documenti distinguono prove locali e cloud.

La fixture dei test menu espone un reset soltanto nel server locale dei test, protetto dal segreto proxy fittizio e da un header di reset dedicato. Una fixture Playwright automatica lo invoca prima di ogni caso: il repository sostituisce sotto la propria coda lo snapshot con una copia profonda iniziale, pubblica la proiezione test e svuota gli stati simulati di pagamenti, immagini e tentativi email. I passaggi interni a ciascun caso restano persistenti. Nessuna route del servizio prodotto importa questo reset.

