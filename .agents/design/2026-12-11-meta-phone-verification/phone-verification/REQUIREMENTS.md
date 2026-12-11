# Requisiti osservabili

- WhatsApp principale se disponibile; SMS alternativo con azione esplicita, senza uscire da PizzaOS. Solo SMS configurato: flusso SMS diretto. Nessun canale: indisponibilità.
- «Non ho WhatsApp» e «Non ricevi il codice? Prova via SMS» aprono SMS, senza invio. Attesa minima 60 secondi condivisa.
- Due integrazioni superadmin indipendenti; assenza di credenziali o disabilitazione impedisce nuovi invii del relativo canale. Collaudo limitato ai destinatari autorizzati; nessun provider simulato nel runtime.
- OTP WhatsApp sei cifre, validità dieci minuti, cinque controlli. Numero invariato/legacy utilizzabile; il candidato non sostituisce il contatto prima della conferma del form.
- Nuova richiesta ammessa sostituisce le precedenti prove non consumate dello stesso account. Richiesta A sostituita da B: controllare A o consumarne la prova è rifiutato, anche dopo una risposta tardiva del provider.
- Retry con stesso requestId e stessi argomenti recupera l'esito senza reinviare. Argomenti diversi generano conflitto. Risposta persa non autorizza invio automatico alternativo.
- I limiti account/numero/rete conteggiano entrambi i canali; budget e costo stimato appartengono alla rispettiva integrazione.
- Esito Meta incerto: codice valido ricevuto può approvare la richiesta corrente. Ricevuta di consegna non equivale a verifica.
- Nessun codice, token o payload sensibile nei log o storage browser; credenziali solamente server.
- Migrazione ripetibile, entrambe le nuove integrazioni inizialmente disabilitate; nessuna ripetizione del backfill legacy.

Scenari da automatizzare nella fase successiva: invii concorrenti, passaggio canale e cooldown, codice precedente, baseline cambiata, scadenza, quinto tentativo, risposta persa, letture tardive, smontaggio, budget/quote condivise, autorizzazioni e consumo atomico.
