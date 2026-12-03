# Requisiti proposti

R1. Modificare un ingrediente non riscrive tutta la sede né ingredienti indipendenti. Due operatori modificano Farina e Pomodoro: entrambe le modifiche sono conservate.
R2. Campi indipendenti dello stesso ingrediente non si annullano: nome Farina → Farina 00, contemporaneo consumo scorta 20 → 19; risultato nome nuovo, scorta 19.
R3. Scritture concorrenti dello stesso campo non si sovrascrivono: scorta attesa 20, corrente 19, proposta 25; conflitto, corrente 19 e bozza 25.
R4. null resta non tracciato; zero resta esaurito. Non introdurre movimenti incrementali.
R5. Nessuna scorta inferiore alle riserve; stessa garanzia con completamento ordini individuali e gruppi. Permessi sede obbligatori, identità da sessione.
R6. Allergeni e configurazione commerciale extra sono unità coerenti. L'ordine extra è atomico e non sovrascrive prezzi/dosi/scorte; un conflitto su un elemento del batch non applica risultati parziali.
R7. Creazione senza duplicare ID; rimozione guidata conserva piano revisionato, ricette, impasti e protezione degli ingredienti riservati. Salvataggi Profilo e vecchi frontend non ripristinano ingredienti obsoleti.
R8. Una modifica accettata aggiorna il catalogo cliente secondo le regole correnti, senza pubblicazione aggiuntiva. Nessun nuovo evento prima del commit.
R9. Un errore mantiene bozza e dati correnti; nessun retry automatico con precondizioni nuove. Esito di rete incerto non è comunicato come salvataggio fallito certo né come successo: conservare bozza e consentire rilettura prima di ripetere una scrittura.
