# Integrazioni della piattaforma e verifica telefono

Owner autorevole: `services/checkout-api`. La console superadmin `/piattaforma/integrazioni` gestisce l'ambiente corrente; gli operatori non hanno accesso. Test e produzione restano separati: nessun comando cambia database o converte risorse. Credenziali e mittenti si configurano sul server; il pannello non legge né salva segreti.

## Configurazione e passaggio a operativo

Il registro comprende Meta WhatsApp e Twilio SMS separati, Stripe, email operative e marketing. Ogni adapter definisce etichetta, requisiti e default; provider futuri usano lo stesso contratto pubblico. L'email di accesso rimane indipendente. Nessun provider di fatturazione è già integrato.

La produzione consente Sandbox e Produzione per i due canali telefonici. Nel test è ammessa solo Sandbox. Disattivato è sempre disponibile. Collaudo telefonico/email con destinatari autorizzati; Stripe con risorse sandbox. Le due integrazioni telefoniche partono disattivate; la migrazione conserva lo storico della precedente integrazione senza abilitarle. Stripe mantiene la modalità dell'ambiente; email conservano anche i controlli del rispettivo sender. `test_open` non aggira l'allowlist piattaforma.

Il superadmin conferma esplicitamente ciascuna integrazione. Patch expected/value per soli campi cambiati; omissione conserva, null non ammesso. Configurazione e audit committati atomicamente con lock. Campi indipendenti convivono; una precondizione superata sullo stesso campo rifiuta tutto il comando. Replay identico innocuo. Dopo risposta incerta la console rilegge prima del retry, conservando bozza e precondizioni. Letture tardive e smontaggio non annunciano successi superati.

Il controllo comune di passaggio a operativo riepiloga modalità e requisiti senza modifiche implicite. Presenza delle variabili significa preparazione locale, non validità remota o consegna. Attivazione con requisiti mancanti rifiutata. Sospensione Stripe blocca nuove operazioni applicative; recuperi di operazioni ammesse, webhook e rimborsi continuano. Gli abbonamenti già creati sul provider continuano il loro lifecycle: sospendere l'integrazione non disdice il rinnovo Stripe.

## Verifica del numero cliente

[Configurazione per sede](../../design/2026-12-16-store-otp/design.md). La configurazione globale riguarda il profilo e il completamento generico. Nei percorsi di checkout individuale e di gruppo il collegamento al telefono conserva la sede anche attraverso il login. GET customer-contact e POST phone-verifications ricevono lo stesso storeId. Un host dedicato rifiuta una sede diversa. La verifica salvata appartiene all’account e non si ripete cambiando pizzeria.

Ogni sede parte con entrambi i canali disattivati, senza ereditare un mittente operativo. Il superadmin salva separatamente modalità, destinatari di collaudo, costo, limite e budget. PATCH /v1/pilot/platform/integrations?id=… usa l’ID opaco del registro. La spesa mensile è distinta per sede e canale, anche cambiando modalità nello stesso mese. Cooldown e conteggi antiabuso restano condivisi. Il retry non può cambiare sede. Cambiando modalità, una prova pendente richiede un nuovo codice. Il recupero di un esito incerto usa il servizio originario. Nessuna attivazione o verifica online implicita.


Completamento dopo login e profilo propongono WhatsApp tramite Meta Cloud API come canale principale. «Non ho WhatsApp» o «Non ricevi il codice? Prova via SMS» aprono il canale SMS tramite Twilio Verify, senza invio automatico: serve un clic esplicito dopo il cooldown condiviso di 60 secondi. Solo SMS disponibile: flusso SMS diretto. Nessun canale disponibile: indisponibilità senza invii. La disponibilità deriva da requisiti e modalità server; destinatario e policy sono ricontrollati a ogni scrittura. La verifica restituisce una prova, senza salvare il contatto. Finché la prova è valida per il numero mostrato, profilo e completamento dopo login mostrano la conferma senza proporre una seconda verifica. Alla scadenza prima del salvataggio ripresentano la richiesta del codice senza inviarlo automaticamente. Nel profilo nome, telefono e prima nascita mantengono la conferma unica. Il numero precedente resta valido fino al salvataggio. Il servizio normalizza il candidato internazionale; senza prefisso usa +39. La prova è privata e legata ad account, numero e telefono atteso originali.

L’ambiente è quello del runtime. Anche se una prova di un altro ambiente fosse presente nello stesso archivio, lettura, replay, controllo e consumo rispondono con forbidden prima di riconciliare il provider o modificare il contatto. Un nuovo invio non sostituisce prove di un altro ambiente. I database restano separati.

Il commit contatto/profilo verifica e consuma la prova nella stessa transazione account e aggiorna le revisioni. Un'altra sessione che cambia il telefono invalida la prova precedente. Anche le vecchie API richiedono la prova per un numero cambiato. Nessuna unicità globale telefono. Ordini storici immutati; nuovi checkout controllano il contatto autorevole senza bloccare recuperi già avviati.

La migrazione qualifica una sola volta come legacy contatti preesistenti e numeri recuperabili dallo storico. Legacy significa utilizzabile, non verificato; i contatti nuovi non acquisiscono questa eccezione. La verifica vale tra sedi. Disabilitare invii non revoca numeri utilizzabili ma impedisce di salvare nuovi numeri senza prova.

RequestId stabile deduplica gli invii. Attesa minima 60 secondi, validità 10 minuti, massimo cinque controlli per richiesta. Limiti giornalieri persistenti conteggiano entrambi i canali per account, numero e rete; la richiesta rispetta la soglia del canale scelto; la rete deriva dal segnale HMAC del proxy fidato, con ripiego locale sull'IP del servizio. Budget mensile separato per integrazione e costo stimato per tentativo in centesimi USD, richiesti prima dell'abilitazione. La riserva conservativa resta impegnata su errori incerti; non equivale alla fattura del provider né garantisce un tetto monetario del provider. Configurare anche i controlli di spesa nel provider.

WhatsApp usa codici a sei cifre generati e controllati dal backend; persistenza del solo digest HMAC con segreto server. Controllo, scadenza e tentativi sono atomici. Una consegna non prova il possesso. Invio WhatsApp incerto: un codice valido ricevuto può approvare la richiesta corrente. Ogni nuovo invio ammesso sostituisce atomicamente le prove precedenti non consumate dell’account (`superseded`), anche cambiando canale; risposta tardiva e vecchia prova non possono approvare o salvare il numero. Il PIN eventualmente riutilizzato da Twilio non rende valida la vecchia prova PizzaOS.

Risposta persa dopo commit: rileggere contatto/verifica prima del retry. Esito incerto del provider: nessun invio automatico alternativo; leggere lo stato e consentire nuova richiesta soltanto esplicita dopo il cooldown. Al rientro di una lettura Twilio, checkout-api acquisisce il lock account e ricontrolla la richiesta incerta originale. Una risposta tardiva non può approvare una prova scaduta, sostituita o con telefono di partenza cambiato. Se il provider non conferma alcuno stato, l’esito resta incerto. Twilio può eliminare una verifica conclusa: 404 non prova il successo e non diventa approvazione. Bozza e numero digitato conservati. Codici e credenziali mai nello storage browser o nei log applicativi.

## Prove e limiti

Suite indipendenti di servizio in `platform-integrations/acceptance.test.ts` e `phone-verification/acceptance.test.ts`; test UI superadmin, widget telefono e contratto profilo. PostgreSQL con schemi isolati su database locale; provider simulati soltanto nei test. Evidenze nel riesame SDD. Nessuna consegna SMS/WhatsApp/email o transazione Stripe online attestata dalle prove locali.

### P0-2 · Risultati locali

[Contratto di origine](../../design/2026-12-11-meta-phone-verification/phone-verification/CONTRACT_DESIGN.md). Test eseguiti con Node 24, PostgreSQL locale e provider simulati. La ricezione è simulata intercettando il codice presso il mittente di test.

| Suite | Comportamento verificato |
| --- | --- |
| [Accettazione telefono](../../../services/checkout-api/src/phone-verification/acceptance.test.ts) | OTP Meta, quinto tentativo, scadenza, richieste simultanee, cambio canale e numero, quote condivise e budget distinti, invalidazione, replay e isolamento del profilo e del contatto |
| [Provider](../../../services/checkout-api/src/phone-verification/provider.test.ts) e [recupero](../../../services/checkout-api/src/phone-verification/recovery.postgres.test.ts) | Template italiano e pulsante, SMS per verifica specifica, errori, esito incerto e risposta tardiva |
| [Checkout](../../../services/checkout-api/src/phone-verification/ordering.postgres.test.ts) | Entrambi i canali, rifiuto prima del salvataggio, rilettura dopo risposta scartata, singola revisione e ammissione al controllo autorevole del nuovo ordine |
| [Widget](../../../apps/client/src/test/phone-verification-fields.test.tsx) | Alternativa esplicita, cooldown, recupero con lo stesso identificativo e risposte dopo cambio numero o smontaggio |

Esecuzione mirata finale del servizio con 76 test superati, di cui 61 sul telefono e 15 sulle integrazioni. Client con 801 test superati, inclusi gli 11 del widget. Lint, TypeScript, build di servizio e client, architettura e copertura MCP verificati.

Regressioni riprodotte e corrette localmente. Una prova test era leggibile in produzione in una fixture condivisa. Una lettura Twilio tardiva poteva registrare approved dopo scadenza o cambio del telefono atteso. I test ora richiedono il rifiuto anche al consumo e verificano lo stato persistito dopo il recupero.

### P0-2 · Pilota test

Controllo in sola lettura su Neon, ramo test e database pizzaos_test. Migrazione meta-whatsapp-twilio-sms presente, nessuna configurazione salvata per le due integrazioni, zero richieste test al controllo. Il default di entrambe è disattivato. Progetto API non visibile al connettore Vercel durante il controllo. Variabili remote da verificare. Il controllo del database precede la prova diretta su Meta.

1. Gestione centralizzata PizzaOS per gli OTP dell’account cliente. In [Meta Business Suite](https://business.facebook.com/) creare il portfolio e confermare l’email. In [Meta for Developers](https://developers.facebook.com/apps/) associare l’app WhatsApp e verificare mittente e destinatario di prova. Per un mittente dedicato verificare il numero e controllarne lo stato. In WhatsApp Manager richiedere un [template di autenticazione con Copia codice](https://www.postman.com/meta/whatsapp-business-platform/request/6vkv46u/create-authentication-template-w-otp-copy-code-button) in italiano. Verificare che il mittente possa usare il template approvato.
2. Creare un [servizio Verify](https://www.twilio.com/docs/verify/api/service) per SMS, controllare le destinazioni consentite e verificare i destinatari in [modalità trial](https://www.twilio.com/docs/verify/quickstarts). Tenere risorse e credenziali test distinte dalla produzione.
3. Verificare il progetto API del pilota e l’ambiente applicativo test prima di configurare le [variabili server](../../../services/checkout-api/src/phone-verification/README.md#configurazione-server) nel gestore dei segreti. Generare un segreto OTP casuale dedicato. Nessun valore in chat, Git, frontend o evidenze. Verificare il rilascio del ramo corretto e i requisiti nel pannello superadmin.
4. Prima di abilitare il collaudo concordare numeri in lista, invii massimi, costo stimato e budget per canale. Configurare anche le protezioni del provider. Non usare destinatari generici. Verificare modalità collaudo, limiti e lista in /piattaforma/integrazioni.
5. Con un account test verificare WhatsApp, controllare che il contatto resti invariato fino alla conferma, salvare e rileggere dopo ricarica. Con un altro account o candidato autorizzato aprire SMS, rispettare il cooldown e inviare esplicitamente. Ripetere conferma e rilettura. Verificare per ciascun canale l’accesso al checkout senza inoltrare ordini o pagamenti. Registrare versione, ambiente, ricezione effettiva, esito, conteggi e costi senza dati personali o codici. Fermarsi in caso di esito incerto e riconciliare prima di altri invii.

### Evidenza diretta Meta

App PizzaOS collegata al portfolio Kremisi, con accesso limitato al Test Messaging Account. Numero di prova assegnato e un destinatario verificato. Token temporaneo generato nel pannello Meta. Un solo invio autorizzato di «Ciao mondo» dalla console di prova. Il webhook ha riportato `sent` e `delivered` per lo stesso messaggio. Il pannello descrive la prova come gratuita. Gli eventi riportano `billable: true` e gli Insight sui prezzi non erano disponibili al controllo. Importo non accertato. Nessun servizio a pagamento attivato. Chiarire la tariffazione prima di ulteriori invii.

Modello `pizzaos_verifica_telefono` inviato per il controllo in WhatsApp Manager, categoria Autenticazione, italiano, Copia codice, scadenza e validità di 10 minuti. Stato osservato «In fase di controllo». Verificare approvazione e utilizzabilità dal mittente prima del collaudo.

### Evidenza diretta Twilio Verify

Nella console Limited trial, un solo SMS di prova al destinatario verificato. Dopo l’inserimento del codice da parte del destinatario, Twilio ha confermato `channel: sms`, `status: approved` e `valid: true`. Verifiche gratuite residue al controllo 39 su 40. Nessun passaggio al piano a consumo. La console mostra un Service SID di prova.

### Evidenza dal pilota PizzaOS

[Rilascio 8dff8add](https://github.com/kremisi-com/pizzaos/actions/runs/49591888945), ambiente applicativo test. Twilio SMS in collaudo con un solo destinatario autorizzato. Limite giornaliero 2, costo interno 1 centesimo USD e budget mensile 2 centesimi USD. Sono contatori interni. Spesa reale autorizzata zero, nessun upgrade.

Dal profilo un solo SMS richiesto e ricevuto. Reinvio bloccato per 60 secondi e conferma disabilitata prima della verifica. Dopo il codice, conferma esplicita e risposta «Modifiche salvate». Profilo ricaricato senza nuova richiesta. Controllo aggregato sul database test con una sola verifica Twilio approvata al primo tentativo, prova consumata e numero corrispondente al contatto verificato.

Con un solo articolo temporaneo, il checkout ha mostrato lo stesso telefono senza richiedere un altro codice. Stato «Riepilogo verificato. Puoi confermare l'ordine.» e comando di invio abilitato. Articolo rimosso e carrello tornato vuoto. Nessun ordine o pagamento. Resta aperto il percorso OTP WhatsApp dal pilota.

La successiva rimozione dell'azione di nuova verifica durante la validità della prova è coperta localmente dai test del profilo e del completamento dopo login, inclusa la scadenza senza reinvio automatico. Il collaudo online sopra descritto precede questa modifica.
