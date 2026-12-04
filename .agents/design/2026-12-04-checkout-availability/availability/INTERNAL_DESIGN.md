# Implementazione

Separare accumulo ricette e analisi delle scorte nel pricing canonico: raccogliere per riga ricetta risolta e indisponibilità, continuare per tutti i prodotti e analizzare insieme. Limite per riga = minimo floor((disponibilità netta - richiesta altre righe)/dose unitaria), clamp [0, quantità richiesta]. Riferimenti assenti/stock zero bloccanti -> zero. Le righe economicamente bloccate del gruppo restano immutabili e consumano secondo il contesto esistente.

Payload aggiuntivo su OrderingError, serializzato solo dopo discriminazione nel gestore HTTP. Il trasporto client verifica forma e coerenza degli indici/quantità. Stato disponibilità distinto dall'errore testuale, collegato alla generazione della richiesta; clear all'avvio lettura, edit, invalidazione, invio incerto. Componente checkout presenta conflitti e callback per indice/quantità, il controller ricontrolla snapshot canonico contro cartRef e usa changeCart. Il guard di contesto locale preesistente protegge da trasferimenti a gruppo/modifica ordine.

Checklist: tutti i conflitti; consumi risolti e null; riserve; alternative condivise; nessuna assegnazione automatica; snapshot e risposte tardive; conservazione del draft; recupero immutato; verifica automatica e conferma separata; errori tecnici distinguibili.
