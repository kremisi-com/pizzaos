# Accordi per la pizzeria

T016, lettura dei documenti per [registrazione e canone](restaurant-onboarding.md) (F26, F20) e protezione dei dati (F24). Admin distribuisce le pagine statiche. Sono consultabili prima di fornire dati, senza autenticazione o JavaScript. Le scelte di prodotto descritte sono quelle richieste per il pilota. La disponibilità dei testi non dimostra l'attivazione dei flussi.

Le [proposte commerciali private](restaurant-proposals.md) aggiungono un percorso di dichiarazione su invito prima della verifica della rappresentanza.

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

## Accordi della pizzeria

T016, decisioni 19–23. Integra la [preparazione e pubblicazione della sede](restaurant-onboarding.md). Il flusso si applica alle sedi registrate. Onboarding, prova, canone, preparazione e Stripe restano indipendenti.

## Titolare o legale rappresentante

Al termine della registrazione e nelle operazioni della sede si apre **Accordi**. L'account titolare associato alla sede dichiara la propria qualifica, accetta separatamente condizioni e accordo sul trattamento art. 28 e conferma la presa visione dell’informativa. Nessuna casella preselezionata, OTP aggiuntivo o consenso presunto. La conferma è esplicita e atomica. Il SuperAdmin può consultare le prove. Un collaboratore o un titolare di un'altra sede non può accedere.

Le copie consultabili sono gli HTML della specifica edizione, con impronte SHA-256 per documento. La prova conserva identità autenticata, nome, email, pizzeria, qualifica, tre dichiarazioni, edizione e ora del database. La prima edizione viene archiviata al primo invio o registrata dal SuperAdmin. Il servizio recupera i tre HTML dall’origine Admin configurata, senza seguire reindirizzamenti. In mancanza di testi validi la conferma non parte. Nessuna data viene ricavata da titoli o fornita dal browser.

## Pubblicazione

Il SuperAdmin confronta l'identità dichiarata con la visura e conferma il controllo nello stesso modulo del sottodominio. Il servizio ricontrolla la prova e i requisiti della sede nella transazione di pubblicazione. Si conservano solo riferimento alla prova, operatore e istante del controllo. Non si carica la visura. Una sede già pubblicata non riceve conferme retroattive.

## Modifiche sostanziali

Dopo la distribuzione dei tre HTML il SuperAdmin confronta i documenti da Pizzerie e comunica le modifiche con un'azione esplicita. Il servizio confronta l’edizione precedente e quella disponibile e registra il preavviso in pannello. Sono richiesti 30 giorni completi dalla comunicazione. Non si sovrappongono preavvisi. Durante il preavviso il titolare vede la decorrenza prevista e la richiesta di nuova conferma. La vecchia prova rimane nello storico.

Alla decorrenza, per le sedi già pubblicate, il SuperAdmin vede in elenco e dettaglio le scadenze mancate. Una firma successiva resta tardiva anche dopo ulteriori edizioni o un cambio di titolare. Il SuperAdmin valuta manualmente la situazione. Nessuna sospensione automatica, accettazione implicita o invio esterno. Le nuove sedi senza prima pubblicazione devono ancora completare le conferme e il controllo iniziali.

## Recupero e verifiche

A dati o documenti cambiati si richiedono rilettura e nuova scelta. Su risposta persa si rilegge la stessa sede prima di riprovare, senza applicare una risposta tardiva a un'altra sede. La ripetizione della stessa conferma non cambia la prova. Una pubblicazione fallita non registra la visura.

Prove locali in restaurant-merchant-fulfillment.postgres.contract.test.ts, restaurant-onboarding.http.contract.test.ts, database-schema.contract.test.ts, agreements.test.tsx e restaurant-onboarding-ui.contract.test.tsx. Le prove con HTML di test non attestano la pubblicazione, l’effettiva comunicazione alle pizzerie o la verifica di visure reali.
