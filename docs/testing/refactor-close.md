# Collaudo manuale del refactoring

Usare una sede di prova sul pilota e due sessioni separate per cliente e operatore. Per il gruppo aprire una terza sessione privata. Usare solo pagamenti simulati su una sede abilitata. Annotare sede, browser, dimensione e passaggio in caso di errore, evitando dati personali e link di invito.

| Percorso | Azione | Risultato atteso |
| --- | --- | --- |
| Menu e magazzino | Aprire la scheda prodotto, provare gli extra, confermare e pubblicare nella sede di prova. Controllare gli utilizzi di un ingrediente su desktop e telefono. | Scheda coerente, extra nel menu cliente, righe allineate su desktop e comandi raggiungibili su mobile. |
| Finestre admin | Aprire la rimozione di un ingrediente e annullare. Ripetere sul ritaglio del logo. | Il focus torna al pulsante iniziale. Nessun dato cambia. |
| Configurazione | Modificare due campi consecutivi, attendere il salvataggio, ricaricare e verificare calendario e fasce. Ripristinare i dati iniziali. | Entrambe le modifiche persistono. Le fasce appartengono alla sede e al giorno scelti. |
| Ordine individuale | Aggiungere una pizza con impasto ed extra, ricaricare, accedere e confermare un ritiro in contanti. | Bozza e note conservate. Totale coerente con il preventivo e una sola comanda in admin. |
| Gruppo | Invitare la seconda persona, aggiornare i contributi e tornare sulla prima scheda dopo una breve disconnessione. | Prezzi aggiornati, bozze conservate e nessun errore superato dopo il recupero. Una sessione estranea non vede dati privati. |
| Quote e promozioni | Attivare un'offerta disponibile, controllare il totale e pagare una quota simulata. Provare l'annullamento consentito su un gruppo di prova. | Nessun doppio addebito o rimborso dopo il reload. Stato coerente nelle due sessioni. |
| Evasione | Avanzare l'ordine in cucina fino al ritiro e provare una consegna con indirizzo valido. | Stato e fascia coerenti tra cliente e operatore, senza ordini duplicati. |

Le verifiche automatiche e i controlli online del rilascio sono separati da questo collaudo. Una simulazione non certifica gli incassi reali.
