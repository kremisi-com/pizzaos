# Requisiti osservabili

- Una consegna completata, corrente o storica, di una sede abilitata ammette una mancia da parte dell'intestatario. Per un gruppo è l'organizzatore. Contanti e carta sono entrambi validi per l'ordine. Ritiro e consegna incompleta sono esclusi.
- La mancia, in EUR, è tra 100 e 2000 centesimi inclusi. Opzioni rapide 100, 200 e 500. Destinatari: locale, rider assegnato o entrambi. Se manca un rider della stessa sede, solo locale. Una mancia di 301 centesimi per entrambi assegna 151 al rider e 150 al locale.
- Ogni ordine ammette un solo incasso riuscito. Tentativi concorrenti recuperano l'operazione già ammessa. Il cliente può cambiare scelta dopo annullamento confermato. Revisioni, ricaricamento e risposte perse non cambiano l'operazione o il destinatario.
- Il locale incassa tramite il suo account Stripe Connect. Commissioni del pagamento a carico del locale. Dopo conferma sono visibili importo e quote. Il registro del gestore è per sede e permette la registrazione della liquidazione dopo il pagamento al rider effettuato all'esterno.
- Le mance usano il collegamento Stripe già gestito dall'onboarding della pizzeria. Una sede senza collegamento operativo non ammette una nuova mancia; una restrizione confermata prima della riserva la impedisce. La riserva già ammessa conserva il conto originale. La scadenza del canone non rimuove la possibilità di lasciare una mancia su una consegna storica quando il conto rimane operativo.
- La quota integralmente rimborsata esce dal dovuto. Rimborso parziale o contestazione aperta sospendono la liquidazione. Un pagamento già liquidato conserva importo, gestore e data, anche dopo rimborsi e disattivazione del rider.
- Il totale ordine e la fedeltà sono indipendenti. La demo conserva le proprie regole.
