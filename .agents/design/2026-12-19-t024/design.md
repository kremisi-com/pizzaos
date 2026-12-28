# T024 — preparazione tecnica, rischio critico

## Estensione approvata · tre destinazioni

### Requisiti e accettazione

Il pilota tecnico riceve automaticamente main, conserva dati e sedi correnti e
resta escluso dalle conversioni. A regime usa pilot.pizzaos.app. Le pizzerie
provano una versione stabile su sandbox.pizzaos.app anche dopo il passaggio a
produzione. Su pizzaos.app la registrazione pubblica con prova e Grow assistito
con pagamento confermato creano direttamente una sede operativa, senza demo
automatica. L'ambiente non implica pubblicazione o attivazione degli ordini.
Prima del cambio approvato gli indirizzi pubblici restano sul pilota.

### Contratto di rilascio

Solo una promozione manuale può selezionare la versione già verificata nel
pilota per sandbox e poi in sandbox per produzione. Rifiutare SHA discordante,
prova mancante, destinazione non isolata, progetto errato e rilascio concorrente.
Una verifica locale, la creazione delle risorse e una build non certificano la
pubblicazione. Non riassegnare domini, abilitare incassi o invii reali senza
conferma. Dopo una risposta incerta rileggere il provider prima di riprendere.

### Progetto interno

Conservare il rilascio esistente e la sua identità GitHub Production. Separare
progetti, code, credenziali, inventario, dati e prove per le due destinazioni
commerciali. I controlli iniziali descritti sotto si applicano finché manca la
verifica dei collegamenti effettivi. Nessun segreto negli artefatti.

## Requisiti e accettazione indipendente

Una revisione può servire tre destinazioni. Il pilota tecnico esistente rimane test.
Una sede demo commerciale non deve condividere con collaudo o produzione ordini, media,
sessioni, credenziali, notifiche, Stripe, telemetria o deploy. Un solo riferimento
condiviso, mancante o ambiguo deve interrompere il piano senza invocare provider.
La prova autonoma dalla landing operativa deve arrivare all’admin di produzione
con piano e attribuzione. La richiesta demo resta separata, senza iscrizione.
Nessuna destinazione commerciale attivabile, neppure con configurazione completa.
Esclusi pannello, checkout, canoni, conversione, DNS, provisioning e invii.

## Contratto

PIZZAOS_RELEASE_TARGET distingue pilot, sandbox, production. PIZZAOS_ENVIRONMENT
rimane test, test, production rispettivamente. Il target appartiene al deploy fidato,
mai a un attributo della sede, un input HTTP o una preferenza del browser.
Conversione ammessa come futura operazione da sandbox a production con identità
e permessi verificati separatamente. Nessuna sessione, URL media privato, segreto
o storico passa tra i due runtime. Il pilota è escluso.
Solo la pipeline pilota esistente ha autorità di scrittura. Il piano commerciale
è pura lettura di inventario approvato e osservazioni redatte relative allo stesso
SHA. Nessun segreto in input. In caso di discordanza o esito incerto rileggere
i binding dal provider e ripetere la verifica prima di qualsiasi futura azione.

## Progetto interno

Vincolare ogni fase pilota prima di accedere alla rete. Per i due percorsi inattivi
confrontare gli identificativi canonici dei provider, incluse impronte delle
credenziali, con un inventario indipendente. Verificare anche la separazione fra
campi diversi e le modalità dei provider. Verifiche locali con dati sintetici,
test negativi in CI. I riferimenti non provano lo stato remoto. Attivazione,
raccolta attestazioni dai provider e verifica online richiedono lavoro separato.

## Correzione del rilascio pilota

Il run 50505427158 ha raggiunto i quattro target e il controllo della landing
ha rifiutato la configurazione a runtime. Rischio critico. In presenza di link
demo preesistenti non conformi il deploy pilota deve fornire le origini canoniche
sia in build che a runtime, indipendentemente da quelle ereditate. La build
Vercel deve fallire prima della promozione se la stessa verifica del server
rifiuta il binding. Nessun fallback da un ambiente commerciale. Verificare
l’invariante con fixture discordanti, build Next e smoke dei cinque domini.
Ripristino autorizzato alla precedente versione verificata d8a4ede4,
nove binding e cinque smoke riletti con successo. Nessuna modifica persistente
alle variabili di progetto, allo schema o al DNS.
