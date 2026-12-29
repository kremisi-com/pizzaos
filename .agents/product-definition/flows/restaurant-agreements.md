# Accordi per la pizzeria

T016, lettura dei documenti per [registrazione e canone](restaurant-onboarding.md) (F26, F20) e protezione dei dati (F24). Admin distribuisce le pagine statiche. Sono consultabili prima di fornire dati, senza autenticazione o JavaScript. Le scelte di prodotto descritte sono quelle richieste per il pilota. La disponibilità dei testi non dimostra l'attivazione dei flussi.

## Percorso

1. Il gestore legge le [condizioni](../../../apps/admin/public/accordi/condizioni.html), distingue il canone della sede dagli acquisti dei clienti e verifica le parti. Può passare all'[accordo sul trattamento](../../../apps/admin/public/accordi/trattamento.html) e all'[informativa al gestore](../../../apps/admin/public/accordi/privacy.html) anche dal collegamento diretto di ciascun documento.
2. Può raggiungere una sezione dall'indice, consultare gli allegati, stampare o salvare il contenuto. In assenza del foglio di stile il testo resta leggibile. Una lettura fallita si può ripetere e non produce un'adesione.
3. Il distinto atto riservato al titolare o legale rappresentante deve associare la sede e la persona alla data, ora, versione e copia esatta di ciascun documento. Un collegamento alla versione corrente non basta come prova. La presa visione dell'informativa rimane distinta. Verifica tramite visura all'approvazione prima della pubblicazione.
4. Per modifiche sostanziali alle condizioni o all'accordo occorre una nuova accettazione prima dell'efficacia, con preavviso di 30 giorni salvo legge. Se manca, esame manuale del SuperAdmin senza blocco automatico o consenso presunto.

## Casi limite e ambito

- La revoca di un canale o una finalità per la sede A non cambia le altre scelte. L'accordo distingue autorizzazione del canale, profilazione e compleanno. Nella cancellazione selettiva i diritti pagati sulle card esistenti sono distinti dai benefici promozionali. [Profilo e vantaggi](customer-profile.md).
- Le richieste dei clienti sono centralizzate dal profilo cliente e via email. Il gestore trova il recapito email nell'informativa. Nessuna pagina esegue cancellazioni, raccoglie dati o attiva fornitori.
- La preparazione del carrello con ChatGPT richiede autorizzazione esplicita revocabile. Conferma e pagamento online avvengono sul sito della sede. Nessun dato personale da XMenu.
- Prima dell'uso reale completare le informazioni evidenziate nei documenti, in particolare ruoli e autorizzazioni dei fornitori, trasferimenti, conservazione, riscontri sulle misure, tracciamento del pannello, referenti e canali effettivamente operativi. Confermare l'offerta applicabile e associare all'atto i testi completati. La revisione professionale futura resta distinta da queste verifiche fattuali.

## Fonti e verifiche

L'identità del fornitore è riscontrata nei [termini clienti](../../../apps/client/app/termini/page.tsx) e nelle informative esistenti [PizzaOS](../../../apps/client/public/privacy/pizzaos.pdf) e [della pizzeria](../../../apps/client/public/privacy/la-pizza-speciale.pdf). Confrontare i servizi con le [integrazioni](platform-integrations.md), il [backup](../../../scripts/pilot-backup/README.md) e il [layout admin](../../../apps/admin/app/layout.tsx). La presenza di un'integrazione non prova il ruolo giuridico o l'ambiente attivo.

Riferimenti normativi consultati per le clausole e l'informativa, [D.lgs. 70/2003, artt. 7 e 12](https://www.parlamento.it/parlam/leggi/deleghe/03070dl.htm), [Regolamento (UE) 2016/679](https://eur-lex.europa.eu/eli/reg/2016/679/oj/ita), in particolare artt. 5–7, 12–22, 28–29, 32–36 e capo V, e [Codice in materia di protezione dei dati personali, art. 130](https://www.garanteprivacy.it/documents/10160/0/Codice%2Bin%2Bmateria%2Bdi%2Bprotezione%2Bdei%2Bdati%2Bpersonali%2B%28Testo%2Bcoordinato%29.pdf/b1787d6b-6bce-07da-a38f-3742e3888c1d?version=1.5).

[Test dei documenti](../../../apps/admin/src/test/restaurant-agreements.test.ts) e [verifiche locali](../../design/2026-12-29-t016-accordi/design.md). La prova dell'atto, i controlli di accesso, la validazione dei fornitori e l'accettazione online restano separati.
