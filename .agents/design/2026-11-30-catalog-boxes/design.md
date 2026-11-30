# Box basate sul catalogo

Andrea richiede che le Box usino i prodotti disponibili nella stessa bozza del menu e condividano la logica generale dei Menu. Prodotti esterni al menu corrente restano fuori perimetro. Nessuna pubblicazione o modifica dei contenuti commerciali reali è implicita.

Il catalogo resta l'unica definizione di ogni Pizza con ricetta, Panino e Prodotto; Magazzino mantiene ricette, scorte e allergeni. Box e Menu sono composizioni a prezzo fisso con variazioni per alternativa. Menu conserva esattamente un prodotto per fase; Box conserva gruppi con quantità esatta/intervallo e ripetizioni. Restano esclusi Box, Menu, Pizza custom e autoriferimenti fra le alternative.

Si estendono i contratti di composizione esistenti (`meal`, `MealStep`, `MealSelection`) anziché introdurre un secondo motore. `resolveMealComposition` diventa il risolutore condiviso di Menu e Box, con regole esplicite per Box e quantità per selezione. I nomi tecnici esistenti non costituiscono tipi commerciali nuovi. Il contenuto fisso della Box usa riferimenti di catalogo in `meal.included`, risolti dallo stesso motore, senza scelte del cliente. I prezzi singoli non sono sommati.

Le vecchie Box dal Magazzino non vengono associate automaticamente a prodotti in base ai nomi. I dati restano leggibili in bozza; l'operatore avvia esplicitamente la riconfigurazione, che conserva nome, descrizione, prezzo, disponibilità, foto e abbinamenti. La pubblicazione e l'ordinazione richiedono la nuova configurazione. Gli ordini storici conservano gli snapshot acquistati.

La modifica attraversa dominio, servizio checkout, editor admin e client, inclusi carrello individuale, gruppo, aggiunte, riordino e riepiloghi/email. Le verifiche devono distinguere contratto, HTTP e interazione browser. Il checkout rimane autorevole per ricette, prezzi e riserve.

Vedere `catalog-composition/REQUIREMENTS.md`, `CONTRACT_DESIGN.md` e `INTERNAL_DESIGN.md`. Test indipendenti dai dettagli di implementazione secondo la skill SDD.
