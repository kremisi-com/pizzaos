# Sequenza e condizioni di completamento

- [x] **01** Ordini operatore e incasso esterno, prove nel design.
- [x] **02** Deroghe cucina e rider con avviso aggiornato e conferma esplicita, senza derogare a chiusure, scorte o zona.
- [x] **03** Rubrica per sede senza account, solo nome e indirizzi della sede, nessuno storico o consenso implicito.
- [ ] **04** Modifica completa con avviso sulle lavorazioni iniziate, mantenendo produzione e importi riconciliati.
- [ ] **05** Quantità richieste, spostate, confermate e prodotte distinte, retry senza doppioni.
- [x] **06** XMenu locale, solo aggregati idempotenti. Verificare 10.782 ordini, 106 settimane, 13 con dettaglio e 3.983 pizze.
- [x] **07** Analytics settimanali, verifiche cronologiche distinte per orizzonte, confronto dei metodi semplici. Riferimenti e orizzonti in [validazione](validation.md).
- [x] **08** Carico per reparto senza duplicare prenotazioni. Stress +20% e +40%.
- [x] **09** Confrontare turni sulle 647 consegne a 33,5 ore. Conferma del titolare, nessun vantaggio presunto.
- [ ] **10** Misurare in servizio qualità, copertura e ritardi. Simulazioni distinte dalle prove reali.


Le spunte indicano il perimetro locale. Per la fase 4 restano i limiti delle variazioni Stripe e dei carrelli con vincoli economici. Per la fase 5 la produzione fisica e le richieste rifiutate prima della registrazione non sono ricostruibili dagli ordini. La fase 6 usa prove sintetiche, senza ricaricare lo storico. Nella fase 9 il confronto puntuale storico resta una simulazione separata dal modello in minuti. La fase 10 richiede osservazione reale.
