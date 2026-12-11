# Integrazioni della piattaforma e verifica telefono

Owner autorevole: `services/checkout-api`. La console superadmin `/piattaforma/integrazioni` gestisce l'ambiente corrente; gli operatori non hanno accesso. Test e produzione restano separati: nessun comando cambia database o converte risorse. Credenziali e mittenti si configurano sul server; il pannello non legge né salva segreti.

## Configurazione e passaggio a operativo

Il registro comprende Meta WhatsApp e Twilio SMS separati, Stripe, email operative e marketing. Ogni adapter definisce etichetta, requisiti e default; provider futuri usano lo stesso contratto pubblico. L'email di accesso rimane indipendente. Nessun provider di fatturazione è già integrato.

Modalità: disattivata, collaudo soltanto in test, operativa soltanto in produzione. Collaudo telefonico/email con destinatari autorizzati; Stripe con risorse sandbox. Le due integrazioni telefoniche partono disattivate; la migrazione conserva lo storico della precedente integrazione senza abilitarle. Stripe mantiene la modalità dell'ambiente; email conservano anche i controlli del rispettivo sender. `test_open` non aggira l'allowlist piattaforma.

Il superadmin conferma esplicitamente ciascuna integrazione. Patch expected/value per soli campi cambiati; omissione conserva, null non ammesso. Configurazione e audit committati atomicamente con lock. Campi indipendenti convivono; una precondizione superata sullo stesso campo rifiuta tutto il comando. Replay identico innocuo. Dopo risposta incerta la console rilegge prima del retry, conservando bozza e precondizioni. Letture tardive e smontaggio non annunciano successi superati.

Il controllo comune di passaggio a operativo riepiloga modalità e requisiti senza modifiche implicite. Presenza delle variabili significa preparazione locale, non validità remota o consegna. Attivazione con requisiti mancanti rifiutata. Sospensione Stripe blocca nuove operazioni applicative; recuperi di operazioni ammesse, webhook e rimborsi continuano. Gli abbonamenti già creati sul provider continuano il loro lifecycle: sospendere l'integrazione non disdice il rinnovo Stripe.

## Verifica del numero cliente

Completamento dopo login e profilo propongono WhatsApp tramite Meta Cloud API come canale principale. «Non ho WhatsApp» o «Non ricevi il codice? Prova via SMS» aprono il canale SMS tramite Twilio Verify, senza invio automatico: serve un clic esplicito dopo il cooldown condiviso di 60 secondi. Solo SMS disponibile: flusso SMS diretto. Nessun canale disponibile: indisponibilità senza invii. La disponibilità deriva da requisiti e modalità server; destinatario e policy sono ricontrollati a ogni scrittura. La verifica restituisce una prova, senza salvare il contatto. Nel profilo nome, telefono e prima nascita mantengono la conferma unica. Il numero precedente resta valido fino al salvataggio. Il servizio normalizza il candidato internazionale; senza prefisso usa +39. La prova è privata e legata ad account, numero e telefono atteso originali.

Il commit contatto/profilo verifica e consuma la prova nella stessa transazione account e aggiorna le revisioni. Un'altra sessione che cambia il telefono invalida la prova precedente. Anche le vecchie API richiedono la prova per un numero cambiato. Nessuna unicità globale telefono. Ordini storici immutati; nuovi checkout controllano il contatto autorevole senza bloccare recuperi già avviati.

La migrazione qualifica una sola volta come legacy contatti preesistenti e numeri recuperabili dallo storico. Legacy significa utilizzabile, non verificato; i contatti nuovi non acquisiscono questa eccezione. La verifica vale tra sedi. Disabilitare invii non revoca numeri utilizzabili ma impedisce di salvare nuovi numeri senza prova.

RequestId stabile deduplica gli invii. Attesa minima 60 secondi, validità 10 minuti, massimo cinque controlli per richiesta. Limiti giornalieri persistenti conteggiano entrambi i canali per account, numero e rete; la richiesta rispetta la soglia del canale scelto; la rete deriva dal segnale HMAC del proxy fidato, con ripiego locale sull'IP del servizio. Budget mensile separato per integrazione e costo stimato per tentativo in centesimi USD, richiesti prima dell'abilitazione. La riserva conservativa resta impegnata su errori incerti; non equivale alla fattura del provider né garantisce un tetto monetario del provider. Configurare anche i controlli di spesa nel provider.

WhatsApp usa codici a sei cifre generati e controllati dal backend; persistenza del solo digest HMAC con segreto server. Controllo, scadenza e tentativi sono atomici. Una consegna non prova il possesso. Invio WhatsApp incerto: un codice valido ricevuto può approvare la richiesta corrente. Ogni nuovo invio ammesso sostituisce atomicamente le prove precedenti non consumate dell’account (`superseded`), anche cambiando canale; risposta tardiva e vecchia prova non possono approvare o salvare il numero. Il PIN eventualmente riutilizzato da Twilio non rende valida la vecchia prova PizzaOS.

Risposta persa dopo commit: rileggere contatto/verifica prima del retry. Esito incerto del provider: nessun invio automatico alternativo; leggere lo stato e consentire nuova richiesta soltanto esplicita dopo il cooldown. Twilio può eliminare una verifica conclusa: 404 non prova il successo e non diventa approvazione. Bozza e numero digitato conservati. Codici e credenziali mai nello storage browser o nei log applicativi.

## Prove e limiti

Suite indipendenti di servizio in `platform-integrations/acceptance.test.ts` e `phone-verification/acceptance.test.ts`; test UI superadmin, widget telefono e contratto profilo. PostgreSQL con schemi isolati su database locale; provider simulati soltanto nei test. Evidenze nel riesame SDD. Nessuna consegna SMS/WhatsApp/email o transazione Stripe online attestata dalle prove locali.

Incremento Meta diretto: [SDD](../../design/2026-12-11-meta-phone-verification/design.md). Suite esistenti riallineate; nuovi scenari di concorrenza/cambio canale e collaudo reale rinviati su richiesta di Andrea. Nessuna credenziale o attivazione esterna effettuata in questo incremento.
