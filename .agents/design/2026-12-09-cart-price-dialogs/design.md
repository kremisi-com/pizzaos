# Timer e modali della garanzia prezzi

Il Client possiede la presentazione del carrello individuale. La garanzia e le azioni restano nel contratto operativo già usato da carrello e checkout.

## Requisiti

- Con una garanzia attiva la home non mostra il riquadro. Il carrello mostra icona e tempo residuo a destra del titolo, con il colore primario chiaro.
- A 03:01 non c'è alcuna proposta. Da 03:00 fino a 00:01, se la proroga è disponibile, appare un modale che spiega la garanzia e offre «Chiudi» e «Proroga di 5 minuti». Chiudi ed Esc rimandano allo stesso carrello, con il timer in corso e senza riproporre la proroga per quella scadenza nella stessa scheda.
- A 00:00 si apre il modale di scadenza. Durante la lettura mostra il messaggio di verifica esistente. Dopo la risposta offre le azioni di verifica già previste, senza perdere le righe o le note. Se una riga non è più ordinabile, si può chiudere il modale e correggerla. Il checkout resta bloccato finché richiesto dal servizio.

## Contratto operativo

La proroga conserva la richiesta `cartPrices(storeId, { action: "extend", token, lines, revision })`. Il servizio valida sede, carrello, revisione e finestra attiva e applica in via atomica una sola estensione di cinque minuti. L'interfaccia impedisce invii paralleli. Il termine cambia esclusivamente dopo una risposta confermata o una nuova lettura autorevole.

Dopo una risposta incerta, rileggere il carrello prima di riabilitare il comando. Ignorare risposte di una composizione o sede superata. Una revisione remota arrivata durante il comando deve essere riletta. Il listino, la verifica delle disponibilità e la conservazione di un tentativo di pagamento esistente continuano a seguire i contratti attuali.

## Presentazione

Il dialog nativo gestisce focus e interazione modale. La chiusura dell'offerta è uno stato della scheda associato a token e scadenza. Lo stato di verifica scaduta riusa il contenuto e le azioni della verifica prezzi. Il testo con il tempo residuo segue il timer, derivato dalla scadenza del servizio.
