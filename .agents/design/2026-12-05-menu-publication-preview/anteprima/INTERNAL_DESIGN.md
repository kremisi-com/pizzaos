# Disegno interno

Nel ramo read-only `menu.previewPublication` di `ordering-service.ts`, dopo controlli di operatore/sede/revisione/bozza, produrre una proiezione con `syncPizzaInventory` dal package pubblico di dominio. Validare poi la proiezione tramite i preparatori pizza/panini esistenti, con le regole publishing attuali, e calcolare l'impatto offerte. Non cambiare il ramo `publish`, non chiamare saveDraft/transact per l'anteprima e non assegnare la proiezione nello stato.

Checklist: firma superata gestita solo nella simulazione; prezzo/dose e catalogo validati; stato invariato; permessi e revisioni preservati; scritture ancora esplicite; nessun DDL o cambiamento del port.
