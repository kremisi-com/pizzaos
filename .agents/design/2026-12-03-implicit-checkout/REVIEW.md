# Verifica locale — 3 dicembre 2026

## Risultato

Implementato il checkout operativo individuale e finale gruppo con accesso come unica azione guest, preventivo automatico su dati completi, ricontrollo al clic e riconferma per variazioni economiche o delle scelte canoniche. Carta compilata conservata durante invalidazioni/3DS; totale zero non monta Stripe durante refresh. Anticipi personali, aggiunte e POC conservano i propri percorsi.

## Controlli eseguiti

- Lint client, typecheck client e build Next isolata `.next-implicit-checkout-build`: superati. Build finale ripetuta dopo l’ultimo aggiustamento totale zero.
- `pnpm architecture:check`: confini e 4 test superati.
- `tests/repository-documentation.test.ts`: 3 test superati.
- Suite client completa: 520/521 superati; timeout nel profilo contatto preesistente, estraneo al checkout. Riesecuzione isolata di profilo e selettore orari: 12/12 superati senza modifiche al profilo.
- Individuale: 29/29 test mirati finali (23 comportamento, 2 pagamento, 4 continuità Stripe/recupero).
- Gruppo: 61/61 test mirati finali (53 gruppo, 6 contatti, 2 totale zero).
- Browser `playwright.checkout-alignment.config.ts`: 12/13 al primo passaggio; le asserzioni del caso recupero extra erano passate ma un route handler ancora attivo falliva nel teardown. Aggiunta attesa `unrouteAll({ behavior: "wait" })`, riesecuzione dello scenario 1/1 superata.
- Browser `playwright.group-ordering.config.ts`: 9/10 al primo passaggio; il caso rimborsi era fermo al caricamento con `SyntaxError: Unexpected end of input`, prima di creare il gruppo. Riesecuzione con server nuovo 1/1 superata.
- Screenshot mobile individuale e gruppo esaminati: dock sopra navbar, nessuna azione manuale di verifica, contenuti raggiungibili. Il testo residuo dell’orario ora descrive il controllo prima dell’invio.
- Diff e stato riesaminati; modifiche di configurazione già presenti escluse dal commit.

## Limiti

Prove locali con fixture/provider del progetto: non attestano un nuovo deploy online, Stripe reale, Google reale o test su dispositivo fisico. I passaggi delle suite estese aggiornati per il nuovo percorso restano distinti dai due gate browser effettivamente eseguiti. Le riesecuzioni sopra non equivalgono a una suite estesa interamente verde in una sola esecuzione.
