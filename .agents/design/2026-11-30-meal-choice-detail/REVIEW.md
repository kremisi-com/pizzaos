# Riesame locale della scheda scelta Menu

## Approvato e implementato

Scheda a pagina intera dell'istanza prodotto per fase; conferma con **Aggiungi al menu** prima dell'avanzamento, annullamento senza salvataggio, nome con pennino e **Personalizza Scelta**. Supplemento zero vuoto, controlli ingrediente invariati. Rimozioni/note e prezzo fisso più variazioni mantengono il contratto esistente. Nessuna nuova route, API o migrazione.

I test sono stati scritti da un agente con soli requisiti/contratto e contesto dei test pubblici, prima dell'implementazione: primo rosso 12 falliti / 2 passati. La verifica aggiuntiva del focus ha individuato e corretto il ritorno a body dopo l'eliminazione della fase con scheda figlia aperta.

## Verificato localmente

| Verifica | Risultato |
| --- | --- |
| Suite client completa | 48 file, 308 test passati prima dell'ultima correzione del focus |
| Suite Meal finale dopo correzione focus | 22 test passati, compresi conferma/annulla e trigger eliminato dal catalogo |
| Meal e recupero prima dei due nuovi test focus | 34 test passati |
| Lint e typecheck client finali | Passati |
| Build client finale | Passata, output isolato `.next-meal-choice-build` |
| Confini architetturali | Passati, inclusi 4 test del controllo |
| Browser `product-detail-consistency.spec.ts` | Passato: Pizza/Panino singoli, schede figlie Menu, Escape, riapertura, note, CTA mobile e preventivo server |
| Browser `product-types.spec.ts` | Passato: pubblicazione, rimozioni Panino, riapertura, supplemento negativo, payload con una sola riga Menu e preventivo a 1150 centesimi |

Comandi: `pnpm --filter @pizzaos/client lint`, `typecheck`, `test`, `build` (con `PIZZAOS_BUILD_DIRECTORY=.next-meal-choice-build`); `pnpm architecture:check`; `pnpm exec vitest run apps/client/src/test/meal-editor.test.tsx`; `pnpm exec playwright test --config playwright.menu-ordering.config.ts` con i due file sopra. Le prove browser usano servizio isolato e viewport 390×844. Esaminati gli screenshot del riepilogo Menu e della scheda figlia: nome/pennino, dicitura concordata, zero senza prezzo e CTA raggiungibile senza sovrapposizioni.

Il primo tentativo di `product-types` si è fermato nella preparazione Box sul vecchio campo Quantità massima. Allineato il solo test ai controlli correnti Quantità richieste/Intervallo/Quantità esatta, conservando le verifiche API 2–4 senza ripetizioni e 3 esatte con ripetizioni; riesecuzione passata. Nessuna modifica runtime admin.

## Limiti ed evidenze

Verifica locale sul checkout canonico del fixture, senza nuova prova online o su dispositivo fisico. Gruppo e aggiunte consumano gli stessi entry point pubblici dell'editor; permessi e callback esterni restano coperti dalle regressioni esistenti. La build segnala l'avviso ESLint Next già presente, senza errori. Ripristinate le sole scritture automatiche di Next nei file di configurazione, conservando le modifiche locali precedenti.
