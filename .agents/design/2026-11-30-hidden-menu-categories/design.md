# Categorie non visibili e componenti di catalogo

Andrea approva categorie non visibili per mantenere nel catalogo prodotti utilizzabili soltanto in Box/Menu, per esempio il singolo supplì. Richiede uno switch accanto a **Modifica nome**, con occhio a sinistra e occhio sbarrato a destra. Nessun nome o contenuto commerciale viene modificato automaticamente.

La categoria introduce `hidden?: boolean`, assente equivale a visibile. Le categorie nascoste rimangono integralmente nell'admin, nelle bozze e nei filtri delle composizioni. Diventano nascoste per il cliente soltanto alla pubblicazione. Un prodotto è acquistabile singolarmente se appartiene ad almeno una categoria visibile; la presenza anche in categorie nascoste non cambia questa possibilità. I prodotti solo nascosti restano disponibili come componenti e mantengono ricette, disponibilità, scorte e allergeni.

Il servizio proietta `standaloneAvailable: false` sui soli componenti non acquistabili singolarmente, preservandoli nel catalogo come riferimenti di Box/Menu. Omette le categorie nascoste dalla navigazione pubblica e impedisce richieste dirette individuali, gruppo e aggiunte. Client, abbinamenti, modifica e riordino rispettano la proiezione, senza confondere disponibilità del componente con acquisto singolo. Gli ordini già confermati o le quote pagate mantengono gli snapshot e le regole di blocco esistenti.

Compito unico con test indipendenti: `category-visibility/REQUIREMENTS.md`, `CONTRACT_DESIGN.md`, `INTERNAL_DESIGN.md`. Nessuna pubblicazione online del menu commerciale è implicita.
