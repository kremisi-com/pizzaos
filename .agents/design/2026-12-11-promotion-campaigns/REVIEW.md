# Riesame dei banner e delle campagne

I test indipendenti coprono destinazione pubblica, isolamento tra sedi, autosalvataggio concorrente, invalidazione atomica del menu, precedenza dei canali, revoche e riconciliazione. Il contratto PostgreSQL usa due pool e sospende un banner prima che il worker acquisisca il claim. La stessa prova verifica che un cambio di sola visibilità mantenga ammissibile la campagna.

Playwright verifica la creazione in Marketing, l'apertura della categoria, la campagna con la sola email selezionata e il collegamento al menu generale quando la promozione viene sospesa. I due scenari browser preesistenti verificano ancora l'offerta con sconto e il premio Cliente del mese. Il test client del service worker verifica l'apertura del link da push e la convalida della destinazione.

Le prove di invio usano mittenti simulati. Il collaudo online con provider SMTP, la ricezione Web Push su dispositivo fisico e il rilascio dell'ambiente pilota restano da registrare separatamente.
