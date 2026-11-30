# Riesame notifiche push ordine

30 novembre 2026. Implementazione nel checkout condiviso, non ancora pubblicata online. Le verifiche sotto riguardano questa copia di lavoro; non rinnovano le evidenze online precedenti.

## Approvato e implementato

Invito post-submission individuale/gruppo, Ok/Non ora, richiesta nativa dal gesto, iscrizione anche per ordini futuri fino al logout, istruzioni Home iOS, push dei principali stati all’acquirente/organizzatore. Contratti pubblici in `@pizzaos/domain`; service worker e presentazione nel client; persistenza, VAPID, sessioni/outbox/dispatch nel checkout service. Infrastruttura disabilitata senza configurazione esplicita.

## Test indipendenti

Agente test con accesso a requisiti e contratti pubblici, senza leggere disegno interno o implementazione. `order-push.contract.test.ts`: 40 test servizio. `order-push.test.tsx`: 15 test client/adapter. Tutti superati. Copertura: consenso diretto, negazione/chiusura, retry, account/endpoint/sessione, logout, deduplica, rollback, lease, scadenza endpoint, retry limitati, stati e rimborsi aggregati gruppo.

## Controlli locali completati

- Client: lint e typecheck finali superati; suite completa 56 file, 394 test superati. Ultima regressione mirata dopo le guardie sulle cancellazioni: 69 test superati. Build produzione isolata `.next-order-push-build` completata.
- Servizio: lint e typecheck superati; suite dedicata di 4 file, 53 test superati (40 contratti indipendenti, 4 HTTP, 5 Auth.js/sessione/logout, 4 adapter Web Push). Nessun invio push remoto.
- Suite generale servizio: 965 test superati, 45 saltati; `realtime/http.contract.test.ts` e `realtime/repository.contract.test.ts` falliscono nel setup perché manca `PIZZAOS_TEST_DATABASE_URL` sul database locale dedicato `pizzaos_individual_test`. Questi risultati precedono gli ultimi test auth/sender, verificati nella suite dedicata. Non è stata usata la connessione del pilota come sostituto.
- Build servizio: preset Vercel completo superato in `.vercel/push-verification-output`; la directory standard contieneva un junction generato da precedenti build Windows che impediva la finalizzazione ripetuta. Nessuna cancellazione necessaria per la build isolata.
- `pnpm architecture:check`: superato, inclusi i quattro test del controllo dei confini. Domain lint/typecheck superati.

## Browser

Suite `pnpm exec playwright test --config playwright.order-push.config.ts`, porte 4131/4134, directory `.next-order-push-e2e`. Usa checkout operativo e service worker effettivi, identità/provider fixture e consenso simulato; non certifica servizi push esterni. Per la ricezione nativa usa Chromium completo in un profilo persistente temporaneo: installare `pnpm exec playwright install chromium --no-shell`. La sola headless shell dell’ambiente non disponeva del servizio notifiche nativo. La push è recapitata tramite CDP al worker reale e verificata con `registration.getNotifications()`, inclusa la destinazione sicura anche con URL esterno nel payload. Risultato finale: 3/3 test superati (42,1 s). ESLint di test e configurazione superato. Verificata visivamente l’anteprima `test-results/order-push/individual-banner.png` prima di Ok; nessuna modifica al worker per adattarlo all’ambiente di test.

## Riprodurre la build servizio isolata

Dalla directory servizio eseguire con `node --input-type=module` una composizione delle API pubbliche `createNitro`, `prepare`, `copyPublicAssets`, `prerender`, `build` da `nitro/builder`: stesso preset `vercel`, `dev:false`, output separato `.vercel/push-verification-output`, publicDir `static` e serverDir `functions/__server.func`; chiudere Nitro in finally. Riutilizzare una directory output priva del junction residuo del builder Windows.

## Limiti e consegna

Applicare la migrazione additiva dei tipi job e configurare `ORDER_PUSH_ENABLED`, chiavi VAPID e subject per ambiente prima del rilascio coordinato. Restano da verificare dispatch cloud e notifiche reali a pagina chiusa su desktop/Android e iPhone installato dalla Home. L’implementazione si integra con `execution-runtime.ts` e `jobs/` del lavoro realtime preesistente e ancora non tracciato alla prima verifica del diff: includere solo le modifiche push, senza committare implicitamente quel lavoro concorrente.

Andrea ha successivamente autorizzato l'integrazione dei lavori delle altre chat nella candidata Realtime. Le notifiche sono quindi incluse nel rilascio coordinato del nuovo runtime. La verifica integrata ha2129test unitari passati senza skip e24configurazioni browser verdi; la ricezione Web Push su dispositivi fisici resta una prova distinta, mentre il dispatch cloud attende configurazione e collaudo del rilascio.
