# Notifiche push ordine

La feature espone `OrderPushPrompt`, presentazione condivisa dai checkout operativo individuale e finale del gruppo. Riceve `OrderPushApi` dalla composizione; account, origine, sede e sessione vengono verificati dal servizio. Il chiamante passa soltanto un ordine con submission confermata. La demo, gli anticipi e i pagamenti ancora da completare non montano l’invito.

Il componente prepara service worker e configurazione prima di abilitare Ok, richiede il permesso nativo esclusivamente dal clic e considera attiva l’iscrizione dopo il salvataggio server. Non ora conserva un marcatore account/ordine in sessionStorage, con fallback memoria; endpoint e chiavi push restano nelle API browser e non in localStorage. Il consenso negato non viene richiesto nuovamente. Un fallimento del servizio permette retry senza duplicare la richiesta nativa già concessa.

Su iOS/iPadOS fuori dalla modalità standalone presenta istruzioni per aggiungere il sito alla Home; `recovery` permette l’attivazione dalla pagina Ordini nell’app installata. Negli altri browser la pagina Ordini non introduce un secondo invito automatico.

`public/order-push-sw.js` visualizza gli aggiornamenti italiani e apre esclusivamente il relativo ordine sulla stessa origine. Non intercetta fetch né conserva risposte di checkout. `app/manifest.ts` abilita apertura standalone con nome e asset già usati dal client.

La configurazione pubblica disabilita l’invito se il servizio non è configurato. Logout, scadenza della sessione, outbox e dispatch sono responsabilità del servizio. Le prove browser con API native simulate non attestano una consegna reale su dispositivi fisici.

Verifica browser: `pnpm exec playwright test --config playwright.order-push.config.ts`. Installare prima Chromium completo con `pnpm exec playwright install chromium --no-shell`: il test usa un profilo temporaneo e la notifica reale del service worker, con invio CDP locale e provider remoto simulato.
