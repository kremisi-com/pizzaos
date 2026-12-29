# Accordi della pizzeria · T016, decisioni 19–23

Rischio critico per identità, isolamento, scritture concorrenti e prima pubblicazione.

## Requisiti e accettazione indipendente

- Registrazione, prova, pagamento e preparazione restano liberi. Dalla sede il titolare accede a una pagina dedicata e verifica i documenti. Dichiara il titolo e distingue condizioni, accordo art. 28 e sola presa visione privacy. Nessuna preselezione o OTP aggiuntivo.
- Collaboratore, titolare estraneo e amministratore senza titolo non firmano nemmeno per richiesta diretta. Identità e ora sono autorevoli. Un cambio successivo non cambia le prove già acquisite.
- Due invii concorrenti o una risposta persa producono una sola prova. Il cambio di versione non trasferisce una spunta. Le risposte di una sede non cambiano l’altra.
- Senza prove iniziali o riscontro manuale della visura da parte del SuperAdmin non si pubblica, neppure con tutti gli altri requisiti soddisfatti. Cambio di firmatario o versione tra verifica e invio invalida il comando. Un conflitto non assegna il dominio e non registra verifiche parziali.
- Per modifiche sostanziali almeno 30 giorni di preavviso in pannello. Nuova accettazione esplicita prima della decorrenza. Alla scadenza senza risposta la sede già pubblicata resta operativa, il SuperAdmin vede la segnalazione per valutazione manuale. Un invio tardivo conserva l'ora effettiva.

## Contratto

Checkout API, sotto restaurant-onboarding. GET stores/:id/agreements per titolare o SuperAdmin, POST per il solo titolare della registrazione associato alla sede. Un invio atomico richiede il riferimento atteso della presentazione, la qualifica dichiarata e le tre conferme distinte. Identità dalla sessione e dalla registrazione, orario del database, versione dai contenuti. Campi omessi, null, extra o non validi rifiutati. Ripetizione identica idempotente. Il SuperAdmin può confrontare e annunciare la nuova edizione con GET e POST platform/agreements, confrontando versione precedente e candidata. Nessuna data impostabile. Pubblicazione tramite POST stores/:id/publish con attestazione esplicita della visura e riferimento esatto alla prova. Unità atomica con dominio e prima pubblicazione. Non si carica né trascrive la visura.

In caso incerto rileggere prima di riprovare, preservare le scelte sulla stessa presentazione. Nessuna coda di firme o autosave. Invalidazioni e cambi sede non riassegnano scelte o attese. Mostrare successo solo su esito confermato.

## Disegno interno

Archivi PostgreSQL in sola aggiunta per documenti, prove e controlli. Prelievo dei tre HTML solo dall'origine Admin configurata, impronte SHA-256 e copia per edizione. Prima edizione al primo invio, successive con preavviso esplicito del SuperAdmin. Serializzare cambio di edizione e firma, rileggere registrazione e prova nella transazione di pubblicazione. Sedi preesistenti già pubblicate senza prove non ricevono attestazioni retroattive. Esclusi contenuto dei documenti, comunicazioni esterne e decisioni automatiche di sospensione.
