# Ordini da Muse

Rischio critico per identità, importi, isolamento e concorrenza. Checkout API possiede l'intero ciclo. In ambiente test un cliente trova il menu pubblico, collega il proprio account, verifica il preventivo di ritiro o consegna, approva l'impegno specifico e segue l'ordine. Il sito interviene per accesso, verifica del contatto e interazione col provider. Nessuna estensione del consenso di Dot o delle capacità operatore.

## Accettazione indipendente

- Dot mantiene il solo salvataggio per 24 ore. Due prodotti da 850 centesimi danno 1700 di subtotale senza ordine, garanzia, riserva o incasso.
- Cliente che concede sola lettura a Muse può consultare lo storico personale. Anche dopo un'altra concessione completa, il primo token e il relativo rinnovo non consentono scritture, compresa la riconciliazione. Revoca e scadenza della sessione fermano uso e rinnovo. Rifiutare callback, PKCE, risorsa o identità alterati.
- A, anche operatore della sede di B, non legge né modifica l'ordine di B col token cliente. Dopo l'accettazione A non può annullare il proprio ordine da operatore attraverso Muse.
- Preventivo identico al web, senza prenotare. Modifica di prodotto anche a prezzo uguale, fascia, indirizzo, metodo, beneficio, ammissibilità o totale invalida la conferma. Una verifica telefonica pendente impedisce l'invio.
- Due invii simultanei o risposta persa producono un solo ordine e un solo addebito. Nessuna sostituzione del tentativo carta con contanti durante la verifica. Il ritorno da 3DS o Satispay non certifica l'incasso. Esito verificabile anche dopo chiusura del browser.
- Su ordine accettato da 800 centesimi, aggiunta da 800 in verifica mantiene 800 e blocca la preparazione. Dopo il pagamento il totale diventa 1600 una volta, preservando note indipendenti. Dopo avvio preparazione recuperare il tentativo originale e rifiutare nuovi invii.
- Gara annullamento e accettazione con un solo vincitore. Rilascio singolo, nessun rimborso per contanti non incassati, rimborso carta distinto fra in corso, fallito e concluso.
- Nessun segreto, dato carta, ID provider, nota libera o istruzione di consegna in risultati, errori o URL. Mostrare la fascia effettiva anche dopo riprogrammazione.

## Verifiche esterne

Il portale [Muse](https://platform.muse.ai/submission) richiede prima la scheda aziendale. Verificare callback e metodo token, ripresa, supporto territoriale, revisore senza codici, autorizzazioni delle sedi e test senza addebiti prima della pubblicazione. Registrare separatamente test locali, prove sandbox, approvazione e pubblicazione. [Linee guida](https://platform.muse.ai/docs) e [termini checkout](https://platform.muse.ai/terms).

## Verifica del server

Dopo l'invio della candidatura il portale richiede la prova di controllo di api.pizzaos.app prima di accedere alla schermata delle credenziali. Il solo percorso assegnato da Meta deve restituire via HTTPS un 200 senza sessione né reindirizzamenti e il solo testo di verifica. Muse consente spazi o un ritorno a capo attorno al testo. Un altro identificativo non deve produrre una risposta di verifica. Nessun cambiamento a permessi, credenziali o operazioni MCP. Rischio standard. Verificare il file nella build, poi l'URL pubblico e infine l'esito nel portale.

## Registrazione automatica di Muse

Il server è stato verificato dal portale. Rischio critico per l'autorizzazione cliente. Il test iniziale del portale ha restituito invalid_client. Il [documento CIMD di Muse](https://platform.muse.ai/oauth/client-metadata.json) è l'identità pubblica del client, con unico callback https://platform.muse.ai/oauth/credential-test/callback, codice con PKCE S256 e nessun segreto. Il server cliente deve riconoscere quel documento e il test di registrazione del portale deve superare il rifiuto iniziale. Rifiutare documenti alterati, URL simili, callback estranee e tentativi sul server operatore. Mantenere i tre strumenti del profilo Dot autenticato e la separazione fra i permessi. La prova OAuth con due utenti di test senza OTP è separata dalla verifica del dominio e dalla registrazione.
