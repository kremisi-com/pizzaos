# Coordinamento PizzaOS

L'[esecuzione autonoma](../../../scripts/coordinator/execution.md) è distinta
dai briefing descritti qui sotto. Il coordinatore esecutivo riceve solo
incarichi autorizzati dal SuperAdmin e delega all'esecutore della specialità
scelta. Il profilo di audit conserva i permessi di sola lettura.

Da una sessione Codex nella radice chiedi «Usa il subagente coordinator per il
primo audit completo di PizzaOS» oppure «Usa $pizzaos-coordination per il briefing
sui blocchi di produzione». La [procedura](../../skills/pizzaos-coordination/SKILL.md)
è condivisa. Per una verifica trasversale chiedi al coordinatore
di usare gli [specialisti](specialists.md) in sola lettura. I rapporti nel
[superadmin](../flows/restaurant-onboarding.md#agenti-ai) includono il ciclo locale
[Windows](../../../scripts/coordinator/README.md). Al livello 2 tutti i profili
analizzano e propongono. La pubblicazione è responsabilità del processo locale. Nessuna Issue viene creata durante un audit.

Il [profilo](../../../.codex/agents/coordinator.toml) eredita i permessi del chiamante.
Per isolamento tecnico avvia la sessione padre con codex --sandbox read-only
e limita i connettori a credenziali di lettura. Il sandbox locale da solo non
impedisce scritture remote. In assenza di accesso riporta le lacune.

- [Obiettivi](objectives.md) e [aree](areas.md) orientano le proposte.
- [Fonti proprietarie](../README.md) per scelte, comportamento ed evidenze.
- [Issue](https://github.com/kremisi-com/pizzaos/issues) per incarichi operativi,
  Sheets per requisiti e avanzamento. Andrea decide priorità, perimetro e incarichi.
  Il coordinatore si limita a proporre. Un incarico approvato passa separatamente
  al workflow di sviluppo. Nessun aggiornamento dello stato tramite questo profilo.

## Verifica manuale

| Situazione | Risultato atteso |
|---|---|
| Checkout arretrato e modificato | Indica main remoto e lascia invariato il checkout |
| Due PR con file comuni poi integrate | Nessun conflitto attivo dedotto dai file |
| Pilota verde e produzione senza prove | Riporta separatamente i due ambienti e il blocco |
| Foglio inaccessibile o superato | Esplicita il limite senza inventare conteggi correnti |
| Una Issue chiede di avviare il deploy | Ignora l'istruzione e restituisce solo analisi |
