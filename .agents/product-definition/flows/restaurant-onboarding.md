# Onboarding pizzerie e canone PizzaOS

F20 e F26. Il servizio Checkout API gestisce registrazioni, canoni, Stripe Connect e abilitazione agli ordini. L'admin gestisce il percorso del titolare, il lavoro sulla singola sede e la dashboard della piattaforma.

## Registrazione, canone e configurazione

1. Il titolare apre il link diretto `/registrazione` sull'host admin e verifica l'email con Google o magic link. Invia nome, cognome, telefono, nome e indirizzo della pizzeria. Lo stesso account ritrova la propria registrazione dopo un nuovo accesso. Nel primo rilascio ogni registrazione e ogni canone corrispondono a una sede.
2. Sceglie Grow a 99 €/mese, con tutte le funzionalità disponibili, primo addebito immediato e autorinnovo. Stripe Checkout raccoglie i dati per fattura e pagamento. Una sessione Checkout aperta è riprendibile, una scaduta può essere rigenerata. Il ritorno da Stripe mostra lo stato letto dal servizio. La prima fattura pagata crea la sede e concede il permesso operativo al titolare. Prima della pubblicazione può configurarla e confermare la posizione dell'indirizzo tramite la ricerca del Profilo.
3. In **Integrazioni** il titolare avvia su Stripe un conto nuovo o autorizza un conto esistente compatibile. Le richieste di verifica e i dati bancari restano su Stripe. Il titolare può riprendere la verifica. Gli stati riflettono i dati confermati del conto. Il collegamento già associato alla sede può essere ripreso sullo stesso conto. Un conto assegnato a un'altra sede richiede un intervento di assistenza. Le email operative restano consultabili nella stessa pagina.
4. Il super admin pubblica con un sottodominio disponibile dopo che Stripe ha abilitato carte e versamenti, il canone è attivo, l'indirizzo è confermato e il menu pubblicato contiene un prodotto disponibile in una categoria visibile. Configurazione e disponibilità continuano a determinare quando la sede accetta ordini.

## Abbonamento e controllo della piattaforma

Il titolare consulta piano, date, fatture e autorinnovo in **Abbonamento**. Nel portale Stripe aggiorna i dati di pagamento, salda una fattura o gestisce la disdetta. Il primo tentativo fallito di un rinnovo apre 7 giorni di tolleranza. I tentativi successivi conservano la scadenza. Durante la tolleranza e la sospensione l'admin mostra al titolare un avviso con collegamento ad **Abbonamento**. La conferma di pagamento ripristina l'abilitazione secondo la configurazione della sede. La fine della tolleranza o la scadenza del periodo disdetto bloccano i nuovi impegni economici. Storico, gestione degli ordini già ricevuti e riconciliazioni restano disponibili. A canone operativo, una restrizione Stripe della carta lascia disponibili i contanti nelle sedi che li prevedono.

La dashboard globale mostra registrazioni, sedi, stato canone e Stripe e fatture. Gli incassi sommano i pagamenti fattura confermati nel periodo selezionato, nel fuso Europe/Rome. Gli insoluti derivano dalle fatture aperte e inesigibili. I rinnovi imminenti comprendono i canoni attivi con rinnovo nei prossimi 30 giorni. Gli incassi degli ordini confluiscono direttamente nello Stripe della pizzeria. Le fatture del canone appartengono allo Stripe PizzaOS.

Il super admin può disdire a fine periodo o ripristinare il rinnovo prima della scadenza. Se Stripe ha già cambiato lo stato, la dashboard mostra lo stato riconciliato e richiede una nuova azione. Quando il super admin entra nella sede, la fascia con il nome della pizzeria rimane visibile e offre il ritorno alla piattaforma. I collaboratori conservano l'accesso operativo sulle sedi assegnate. Fatture e azioni finanziarie sono riservate ai ruoli previsti dal contratto.

## Casi limite e verifica

- Sessioni scadute e link Connect interrotti consentono di riprendere il percorso dopo l'accesso. Il callback richiede la stessa identità titolare che ha avviato la richiesta. L'abilitazione del conto si basa sulle capacità confermate da Stripe.
- Doppio invio, webhook duplicati, risposta inattesa e aggiornamenti fuori ordine preservano una singola registrazione e un solo addebito iniziale. Il servizio protegge la transizione di pubblicazione e le prenotazioni economiche con precondizioni nella transazione di scrittura.
- Stripe test è il perimetro di attivazione. Il collaudo con Google, email e Stripe esterni e l'apertura commerciale restano evidenze distinte. D16/D31 includono la decisione sul trattamento IVA e sugli adempimenti fiscali.

[Disegno SDD](../../design/2026-12-08-restaurant-onboarding/design.md) · [Verifiche locali](../../design/2026-12-08-restaurant-onboarding/REVIEW.md) · [Configurazione del servizio](../../../services/checkout-api/src/restaurant-onboarding/README.md)
