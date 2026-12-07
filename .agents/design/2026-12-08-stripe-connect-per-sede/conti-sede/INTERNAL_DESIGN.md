# Progetto interno

- Salvare una riga di collegamento unica per sede e ambiente, con ruolo d’abilitazione verificato, stato, revisione e ricevuta di creazione. Impedire che un conto sia usato per due esercenti distinti nello stesso ambiente. Riservare la creazione in modo atomico e rendere durevoli i parametri e la chiave d’idempotenza prima della chiamata Stripe. Il retry riprende la stessa creazione. Se la risposta resta incerta oltre la finestra garantita, riconciliare prima di creare di nuovo.
- Usare Account Links con URL di ritorno e rinnovo autenticati, legati alla sede. Assegnare al server il conto già associato. Verificare nuovamente Stripe al ritorno e su `account.updated`. Letture tardive e webhook concorrenti applicano aggiornamenti con precondizioni sulla revisione e ricaricano il conto dopo un conflitto. Uno stato Stripe riattivato non sovrascrive un’abilitazione revocata dal team.
- Importazione operativa con anteprima, controlli ambiente e titolarità, risultato per sede e scrittura condizionata alla revisione riletta. Ripetere l’importazione dello stesso abbinamento restituisce lo stesso risultato. Verificare lo stato effettivo prima di spostare la fonte della configurazione.
- Nel pannello, una risposta relativa alla sede precedente non aggiorna l’editor corrente. Il cambio di autorizzazione lato server prevale su un link tardivo. Un link scaduto si rigenera per il conto esistente.

## Verifica

- Isolamento dei ruoli e dell’ambiente.
- Un solo account dopo avvii concorrenti e dopo una risposta persa.
- Ritorno in attesa, restrizione successiva e compatibilità di una sede già configurata.
