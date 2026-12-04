# Profilo cliente

Feature operativa per dati personali/fiscali, coupon, comunicazioni e piani. La composizione inietta i contratti pubblici di `@pizzaos/domain`; nessun accesso a servizi o persistenza dal browser. `FoodProfileShell` conserva sede e account e coordina preferenze alimentari, wallet e logout già esistenti.

`createFieldEditor` serializza scritture expected/value. Modificare un campo aggiorna il draft, il blur ne richiede il salvataggio; una risposta canonica aggiorna soltanto i valori non modificati nel frattempo. Solo i campi del proprio commit aggiornano le precondizioni della coda. Letture remote non sostituiscono bozze o richieste incerte. Riprova rilegge l'esito originale prima di scrivere; un conflitto conserva la bozza fino a una scelta esplicita. Un editor smontato non invia la coda. Confronti oggetti semantici, array ordinati.

La nascita richiede Conferma data di nascita, poi è di sola lettura. Dati fiscali autosalvati solo quando completi; non richiedono né emettono documenti. Le preferenze email/push promozionali riguardano la sede e restano distinte dalle push operative del dispositivo.

I piani usano acquisto separato: preparazione server idempotente, condizioni acquistate visibili, conferma carta tramite Stripe Elements e riconciliazione autorevole. `sessionStorage` contiene soltanto ID di recupero non segreti (account/sede, piano, richiesta, membership), mai clientSecret o carta. Un acquisto con risposta persa viene recuperato prima di iniziarne un altro. Letture precedenti non sostituiscono un'operazione più recente. Nessun prezzo/saldo fidato nel browser.

Comportamento e limiti: [flusso proprietario](../../../../../.agents/product-definition/flows/customer-profile.md). Test indipendenti in `src/test/customer-profile-complete.contract.test.tsx`; prova browser `pnpm exec playwright test --config playwright.checkout-profile.config.ts` dalla root. Le fixture non attestano Stripe/email/push reali.
