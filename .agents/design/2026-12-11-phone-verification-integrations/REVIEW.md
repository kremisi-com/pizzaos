# Riesame dell'integrazione

## Implementato

Piano approvato implementato nei sorgenti di questo commit: registro estendibile e console superadmin, modalità per ambiente, controllo preparazione, Twilio Verify SMS/WhatsApp, prove consumate atomicamente nei contatti/profili, qualificazione legacy una sola volta e controlli checkout autorevoli. Stripe onboarding supporta produzione con risorse separate. Email operative/marketing controllate dalla policy; email di accesso indipendente. Billy non integrato.

Requisiti e contratti sono stati consegnati all'agente dei test prima dell'implementazione, senza INTERNAL_DESIGN o sorgenti produttivi. Test di concorrenza PostgreSQL, codice errato/scaduto, quote per account/numero/rete, budget, risposta persa, prova non trasferibile, claim interrotta, risposte tardive e recupero dei tentativi preesistenti. Pool policy dedicato per non esaurire il pool delle transazioni onboarding. Verifiche tenant aggiornate insieme alle route account.

## Evidenze locali

- Suite completa client: 779 test passati; successivi contratti profilo completo (19), widget (7) e completamento (7) passati.
- Suite admin: 613/614 passati durante modifiche concorrenti della base; il singolo errore nella navigazione demo è risolto dalla fixture presente nella base finale. Rilettura mirata navigazione (9) e console integrazioni (4) passata.
- Suite completa servizio: 2119/2126 passati. I sette errori iniziali appartenevano a identità/gruppo senza schema pubblico nel nuovo database locale, benchmark avviato con Node 25 invece del richiesto Node 24, e impronte MCP superate dopo la modifica concorrente dei contratti nella base. Applicata la migrazione soltanto sul PostgreSQL locale dedicato, rieseguiti i quattro file con Node 24: 40/40 passati. Nessun errore di asserzione rimasto senza verifica.
- Schema/migrazione e privilegi effettivi: 61/61 passati, inclusi inserimento audit con identità dal ruolo limitato e rifiuto delle modifiche ai marcatori/registri permanenti. Contratto schema rigenerato e controllato su PostgreSQL 18 loopback `pizzaos_individual_test`.
- Integrazioni: 13 test indipendenti, inclusi destinatari telefono/email invalidi rifiutati atomicamente senza alterare le precondizioni; telefono: 26 indipendenti, 5 guardie/migrazione, 4 adapter Twilio, 2 HTTP, 2 recuperi claim; whitelist Stripe: 2. Tutti passati nella regressione locale.
- Playwright `playwright.checkout-profile.config.ts`: 7/7 passati, inclusi SMS, WhatsApp e conferma unica profilo con provider/API di test. Screenshot e assenza overflow a 390/1280 px; controllo visivo della schermata mobile.
- Lint, typecheck e build di client/admin/servizio riusciti; lint/typecheck dominio riusciti. Architettura, controlli documentali e decisione MCP per i sorgenti modificati verificati. La rigenerazione della fixture MCP aggiorna soltanto le impronte dei contratti già cambiati nella base, senza nuovi tool.

Le prime esecuzioni PostgreSQL sotto il carico delle suite parallele di un altro lavoro hanno prodotto timeout; la regressione seriale successiva ha passato i percorsi interessati. Non sono stati aumentati i timeout né indeboliti i controlli per farli passare. Build e test locali non attestano un deploy remoto.

## Collaudo reale e limiti operativi

Credenziali Twilio non presenti nella configurazione locale: nessun SMS/WhatsApp reale inviato. Configurare lato server `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID` e i canali effettivamente pronti; WhatsApp richiede il mittente Business associato a Verify. Nel superadmin impostare destinatari E.164 di collaudo, budget stimato e limiti prima di abilitare. Il trial Twilio richiede anche destinatari autorizzati nel provider. Ripetere i due percorsi reali e registrare versione/ambiente/esiti separatamente.

Per il lancio predisporre database, chiavi Stripe private/pubbliche, prezzo, Connect e webhook di produzione coerenti e collaudare ordine/rimborso, canone e consegne email. Il pannello non trasforma risorse test in risorse live e la presenza delle variabili non prova la corrispondenza remota degli account. Non è stato eseguito un collaudo economico online in questo incremento.

Sospendere Stripe impedisce nuove creazioni applicative; recuperi e rimborsi restano disponibili, inclusi tentativi pre-rilascio inventariati dalla migrazione. Evitare nuovi tentativi del vecchio runtime tra migrazione e promozione del rilascio pilota. La disponibilità carta nel catalogo continua a riflettere Connect: una pagina aperta può ancora proporla e ricevere il rifiuto autorevole alla conferma. La sospensione non disdice i rinnovi che Stripe esegue per abbonamenti esistenti.

Il budget telefonico usa una riserva prudenziale configurata, non la fattura effettiva del provider. Esiti Twilio non dimostrabili restano incerti, anche dopo un 404; nessuna approvazione presunta. Le nuove richieste rimangono esplicite dopo il cooldown. Le configurazioni dei provider futuri richiederanno adapter e collaudi propri.
