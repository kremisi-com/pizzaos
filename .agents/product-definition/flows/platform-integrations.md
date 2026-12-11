# Integrazioni della piattaforma e verifica telefono

Owner autorevole: `services/checkout-api`. La console superadmin `/piattaforma/integrazioni` gestisce l'ambiente corrente; gli operatori non hanno accesso. Test e produzione restano separati: nessun comando cambia database o converte risorse. Credenziali e mittenti si configurano sul server; il pannello non legge né salva segreti.

## Configurazione e passaggio a operativo

Il registro comprende verifica telefono, Stripe, email operative e marketing. Ogni adapter definisce etichetta, requisiti e default; provider futuri usano lo stesso contratto pubblico. L'email di accesso rimane indipendente. Nessun provider di fatturazione è già integrato.

Modalità: disattivata, collaudo soltanto in test, operativa soltanto in produzione. Collaudo telefonico/email con destinatari autorizzati; Stripe con risorse sandbox. La verifica parte disattivata. Stripe mantiene la modalità dell'ambiente; email conservano anche i controlli del rispettivo sender. `test_open` non aggira l'allowlist piattaforma.

Il superadmin conferma esplicitamente ciascuna integrazione. Patch expected/value per soli campi cambiati; omissione conserva, null non ammesso. Configurazione e audit committati atomicamente con lock. Campi indipendenti convivono; una precondizione superata sullo stesso campo rifiuta tutto il comando. Replay identico innocuo. Dopo risposta incerta la console rilegge prima del retry, conservando bozza e precondizioni. Letture tardive e smontaggio non annunciano successi superati.

Il controllo comune di passaggio a operativo riepiloga modalità e requisiti senza modifiche implicite. Presenza delle variabili significa preparazione locale, non validità remota o consegna. Attivazione con requisiti mancanti rifiutata. Sospensione Stripe blocca nuove operazioni applicative; recuperi di operazioni ammesse, webhook e rimborsi continuano. Gli abbonamenti già creati sul provider continuano il loro lifecycle: sospendere l'integrazione non disdice il rinnovo Stripe.

## Verifica del numero cliente

Completamento dopo login e profilo condividono scelta SMS/WhatsApp e codice. La verifica restituisce una prova, senza salvare il contatto. Nel profilo nome, telefono e prima nascita mantengono la conferma unica. Il numero precedente resta valido fino al salvataggio. Il servizio normalizza il candidato internazionale; senza prefisso usa +39. La prova è privata e legata ad account, numero e telefono atteso originali.

Il commit contatto/profilo verifica e consuma la prova nella stessa transazione account e aggiorna le revisioni. Un'altra sessione che cambia il telefono invalida la prova precedente. Anche le vecchie API richiedono la prova per un numero cambiato. Nessuna unicità globale telefono. Ordini storici immutati; nuovi checkout controllano il contatto autorevole senza bloccare recuperi già avviati.

La migrazione qualifica una sola volta come legacy contatti preesistenti e numeri recuperabili dallo storico. Legacy significa utilizzabile, non verificato; i contatti nuovi non acquisiscono questa eccezione. La verifica vale tra sedi. Disabilitare invii non revoca numeri utilizzabili ma impedisce di salvare nuovi numeri senza prova.

RequestId stabile deduplica gli invii. Attesa minima 60 secondi, validità 10 minuti, massimo cinque controlli per richiesta. Limiti giornalieri persistenti per account, numero e rete; la rete deriva dal segnale HMAC del proxy fidato, con ripiego locale sull'IP del servizio. Budget mensile e costo stimato per tentativo in centesimi USD, richiesti prima dell'abilitazione. La riserva conservativa resta impegnata su errori incerti; non equivale alla fattura Twilio né garantisce un tetto monetario del provider. Configurare anche i controlli di spesa nel provider.

Risposta persa dopo commit: rileggere contatto/verifica prima del retry. Esito incerto del provider: nessun invio automatico alternativo; leggere lo stato e consentire nuova richiesta soltanto esplicita dopo il cooldown. Twilio può eliminare una verifica conclusa: 404 non prova il successo e non diventa approvazione. Bozza e numero digitato conservati. Codici e credenziali mai nello storage browser o nei log applicativi.

## Prove e limiti

Suite indipendenti di servizio in `platform-integrations/acceptance.test.ts` e `phone-verification/acceptance.test.ts`; test UI superadmin, widget telefono e contratto profilo. PostgreSQL con schemi isolati su database locale; provider simulati soltanto nei test. Evidenze nel riesame SDD. Nessuna consegna SMS/WhatsApp/email o transazione Stripe online attestata dalle prove locali.
