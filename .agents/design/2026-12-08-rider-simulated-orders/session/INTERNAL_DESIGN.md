# Implementazione

La composizione legge sessione e sedi con l’adapter individuale esistente e risolve la sede attiva con la stessa regola della shell. Una proiezione traduce la settimana tipo in minuti di scenario. Per date protette e calendari legacy riusa le fasce datate esposte dal servizio. Il reducer riconosce le interruzioni tra finestre, conta i posti occupati e campiona le fasce libere con priorità decrescente. L’intervallo esatto assegnato sulla tappa resta disponibile finché una selezione manuale lo sostituisce.

- [x] Sede autorizzata e calendario esistente.
- [x] Sessioni separate da chiusura e mezzanotte.
- [x] Preferenza riproducibile, capienza e risposta a sessione piena.
- [x] Intervalli reali e modifica manuale.
