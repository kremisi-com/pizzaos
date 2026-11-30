# Email operative della sede

La feature presenta lo stato autorevole degli invii attraverso il port pubblico `OperationalEmailApi`. L'entry `index.tsx` esporta `OperationalEmailPanel`, con sede, versione di refresh e intervallo polling opzionali. Non invia email e non importa implementazioni del servizio o composizione.

La lista distingue evento, destinatario, stato, tentativi, data e prossimo retry. Gli errori hanno testo controllato per codice; eccezioni, configurazione SMTP e segreti non vengono stampati. La composizione incrementa `refreshVersion` quando cambia la revisione push degli invii della sede o quando recupera la connessione. La feature non avvia timer di lettura. La risposta della sede precedente non appare dopo cambio sede e le revisioni precedenti non sovrascrivono quelle più recenti.

L'admin legge l'outbox della propria sede, senza endpoint browser di invio o simulazione. Un errore email non impedisce il normale lavoro sull'ordine. Lo stato resta sempre nell'app; WhatsApp resta manuale. SMTP, policy destinatari e retry persistenti appartengono a `services/checkout-api`.

Verifica: test/lint/typecheck/build admin, architettura e `pnpm exec playwright test --config playwright.operational-emails.config.ts`. Specifica `.agents/design/2026-11-05-operational-emails/`.
