# Contratti

L'associazione amministrativa si applica al database test, a una sede già pubblicata con sottodominio, e a un account Auth.js identificato, verificato e abilitato sulla sede. Un'eventuale aggiunta staff è autorizzata esplicitamente tramite il flusso esistente. Una registrazione nuova e una sede esistente hanno le stesse fatture e lo stesso Checkout del titolare. L'associazione è una riga di onboarding con store_id esistente, provisioned=true, adopting_existing_store=true, published_at=null prima del passaggio. Una registrazione altrui per titolare o sede produce conflitto.

Il port di registrazione restituisce il piano fino al primo pagamento confermato, anche per la sede già esistente. Un'adozione pendente mantiene il percorso ordini pilota. Il passaggio richiede fattura iniziale confermata, canone attivo e Connect pronto e avviene nella scrittura autorevole di Billing o Connect. published_at segna il passaggio alle regole Grow. La sede è già pubblicata nella console durante l'attesa; il superadmin non ripubblica il sottodominio.

POST /stores/:id/grow/checkout è riservato al superadmin e accetta solo un'adozione predisposta e non pagata. Crea o riusa una sessione Stripe per il titolare associato; ritorno e annullamento riportano all'Abbonamento della sede. La piattaforma mostra l'azione soltanto quando il Checkout risulta disponibile.
