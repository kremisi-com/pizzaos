# Disegno interno

Estendere OrderingMenuSection e IndividualProduct senza migrazione DDL (snapshot JSON). Validare hidden booleano e campi sorgente stretti. Calcolare ID visibili dalle sezioni pubblicate; applicare guardia alle sole righe top-level del preventivo canonico, dopo la gestione di righe bloccate già pagate. Non filtrare products prima di risolvere figli Box/Menu. Nella proiezione pubblica marcare i soli componenti false, rimuovere sezioni hidden e abbinamenti a componenti hidden-only. Conservare la policy stock/hide esistente.

Admin: componente locale switch con SVG inline decorativi, checked=hidden, track/knob verso destra se hidden, CSS Modules e token brand. onChange categoria tramite callback esistente, senza modifiche ai valori commerciali. Preview itera le sole categorie visibili; mantiene mappa completa dei prodotti per le composizioni.

Client: filtrare sezioni hidden anche con cataloghi ricevuti direttamente, senza fallback quando menu.sections è vuoto. Ignorare standaloneAvailable=false nelle offerte/abbinamenti/aggiunte. Disabilitare conferma top-level e segnalare lineIssue; non applicare la guardia alla scheda figlia di un bundle. Carrelli, storici e storage non eliminano righe automaticamente.

Checklist: [x] contratti [x] validazione/API [x] guardia canonica [x] proiezione [x] switch/admin/preview [x] client/offerte [x] composizioni [x] regressioni [x] browser [x] documentazione. Commit/push dopo la revisione finale dell'indice Git, con verifica del commit remoto.
