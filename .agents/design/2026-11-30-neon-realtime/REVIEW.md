# Verifiche dell'incremento

Stato: in implementazione. Non attesta un rilascio o un cutover cloud.

- Base iniziale bf36bff, modifiche copertina/logo e configurazione sede preesistenti escluse dai commit.
- Agente test indipendente senza accesso al codice o al disegno interno: RED su tre import assenti (proiezione, planner, controller), poi 24 test di contratto verdi.
- PostgreSQL 18 avviato in container locale isolato, bind loopback55438 e database pizzaos_individual_test. Primi4test repository reali passati; nessuna certificazione completa ancora.
- Dipendenze pin iniziali: @neon/realtime0.2.2, workflow5.8.0, Nitro3.0.261103-rc. Build/test integrazione ancora da completare.
- La verifica costi/soak e il collaudo sandbox online non sono ancora eseguiti. Non marcare la release stabile prima dei gate approvati.
