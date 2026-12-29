# Profilo cliente

La modifica telefono verifica il candidato tramite `PhoneVerificationApi` prima della conferma unica dei dati personali. Il vecchio contatto resta utilizzabile; il comando include `phoneVerificationId` e mantiene expected/value originali. Risposte tardive non approvano un candidato cambiato; dopo risposta persa si rilegge prima del retry. [Regole](../../../../../.agents/product-definition/flows/platform-integrations.md#verifica-del-numero-cliente).

Feature operativa per dati personali/fiscali, coupon, comunicazioni e piani. La composizione inietta i contratti pubblici di `@pizzaos/domain`; nessun accesso a servizi o persistenza dal browser. `FoodProfileShell` conserva sede e account e coordina wallet e logout. L’editor delle preferenze alimentari è conservato ma nascosto.

`createFieldEditor` serializza scritture expected/value. Modificare un campo aggiorna il draft; i dati personali richiedono «Conferma nuovi dati» e inviano in un solo comando i campi cambiati, mentre il blur salva i dati fiscali completi; una risposta canonica aggiorna soltanto i valori non modificati nel frattempo. Solo i campi del proprio commit aggiornano le precondizioni della coda. Letture remote non sostituiscono bozze o richieste incerte. Riprova rilegge l'esito originale prima di scrivere; un conflitto conserva la bozza fino a una scelta esplicita. Un editor smontato non invia la coda. Confronti oggetti semantici, array ordinati.

[Preferenze e compleanno per sede](../../../../../.agents/product-definition/flows/customer-marketing-preferences.md) sono gestiti da ProfileCommunications, condiviso con lo storico ordini. Matita e fondo chiaro indicano i campi modificabili; lucchetto e fondo attenuato distinguono email. Dati fiscali autosalvati solo quando completi; non richiedono né emettono documenti. Le preferenze email/push promozionali riguardano la sede e restano distinte dalle push operative del dispositivo.

I piani usano acquisto separato: preparazione server idempotente, condizioni acquistate visibili, conferma carta tramite Stripe Elements e riconciliazione autorevole. `sessionStorage` contiene soltanto ID di recupero non segreti (account/sede, piano, richiesta, membership), mai clientSecret o carta. Un acquisto con risposta persa viene recuperato prima di iniziarne un altro. Letture precedenti non sostituiscono un'operazione più recente. Nessun prezzo/saldo fidato nel browser.

Lo switch temporaneo «posizione rider simulata» è in **Accesso e account**. È spento di default. La preferenza di collaudo si conserva nel browser per il solo account corrente. Spegnerla ripristina la lettura del GPS reale della consegna. [Tracking negli ordini](../orders/README.md)

In **Fedeltà e vantaggi** il cliente del mese trova il coupon personale nel wallet oppure l'offerta assegnata con il collegamento al configuratore della stessa sede. La lista è restituita per l'account autenticato e riletta al cambio sede o su invalidazione. [Requisiti](../../../../../.agents/design/2026-12-11-customer-of-month/design.md).

Comportamento e limiti: [flusso proprietario](../../../../../.agents/product-definition/flows/customer-profile.md). Test indipendenti in `src/test/customer-profile-complete.contract.test.tsx`; prova browser `pnpm exec playwright test --config playwright.checkout-profile.config.ts` dalla root. Le fixture non attestano Stripe/email/push reali.
