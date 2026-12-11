# Riesame locale dell'incremento

## Implementato

- Meta Cloud API invia template autenticazione italiano; PizzaOS genera e controlla OTP WhatsApp con HMAC e confronto costante. Twilio Verify invia solo SMS.
- Integrazioni `meta_whatsapp` / `twilio_sms` separate, inizialmente disattivate. Requisiti non segreti nel pannello, budget indipendenti e conteggi antiabuso condivisi.
- Migrazione versionata e ripetibile: digest, attribuzione integrazione e `superseded`; vecchie impostazioni conservate e backfill legacy non ripetuto.
- WhatsApp principale e alternativa SMS esplicita, cooldown conservato, canali ammessi dal server, risposte obsolete scartate. Nessun invio al cambio canale.
- Creazione e sostituzione sotto lock account; controlli acquisiscono il lock policy prima dell'account. Approvazione oltre scadenza non viene esposta come successo; consumo resta atomico nel profilo/contatto.

## Verifiche eseguite

- Typecheck e lint di servizio, admin e client: PASS. Build servizio, admin e client: PASS. Confini architetturali: PASS. Contratto schema rigenerato e verificato sul PostgreSQL locale: PASS.
- Suite esistenti di telefono, integrazioni e schema: 115/115 PASS in prima esecuzione. Dopo gli ultimi rinforzi: 114/115 PASS; un caso temporale sulla migrazione ha superato la soglia durante altre sessioni concorrenti sul PostgreSQL locale. Ripetuto isolatamente: PASS (gli altri 60 casi del file esclusi da quel comando). Nessun timeout trasformato in PASS tramite aumento delle soglie.
- Suite UI esistenti: widget 7/7, completamento contatto 7/7, contratto profilo 20/20 e console superadmin 4/4 PASS. Fixture e selettori aggiornati, nessun nuovo scenario o suite.
- Copertura MCP dichiarata per i sorgenti dell'incremento; nessun tool OTP aggiunto. Revisione statica indipendente dei percorsi concorrenti ha portato ai rinforzi su scadenza e ordine dei lock.

## Limiti e lavoro rinviato

La suite completa del servizio è stata avviata e poi interrotta dopo timeout in flussi OAuth Dot, contratto commerciale MCP e mance, durante altre sessioni di test sullo stesso PostgreSQL. Non viene dichiarata superata. Ambiente locale Node 25.2.1, mentre il servizio dichiara Node 24 e la build genera runtime Node 24.

Su richiesta di Andrea restano da creare le nuove suite per adapter Meta, cambio canale, sostituzione e concorrenza. I test esistenti non costituiscono copertura completa di questi nuovi comportamenti. Credenziali, approvazione template, attivazioni, consegna reale e collaudo cloud non effettuati.

La sostituzione invalida la vecchia richiesta/prova PizzaOS; Twilio può riutilizzare le stesse cifre del PIN durante la propria finestra. Nessuna promessa di rotazione del PIN SMS. Nessuna risorsa provider creata o configurata da questo lavoro.
