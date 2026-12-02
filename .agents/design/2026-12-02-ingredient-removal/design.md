# Eliminazione guidata ingredienti

L'operatore elimina una voce del Magazzino risolvendo prima tutti i riferimenti nel menu pubblicato e nelle bozze salvate. Il servizio produce un piano revisionato, con una riga per prodotto ordinario o componente pizza comune. Le scelte sono applicate in una sola transazione insieme alla rimozione dal Magazzino. Nessuna modifica degli ordini storici o delle riserve.

Scelte confermate da Andrea: comprendere tutte le bozze; per componenti comuni scelta unica con elenco prodotti; sostituto già presente mantiene la propria quantità; un collegamento impasto richiede sostituzione. Conferma successiva: l'extra automaticamente offerto dal Magazzino scompare con l'ingrediente; le sostituzioni riguardano le ricette incluse. L'interfaccia resta nel Magazzino, senza pubblicazioni intermedie.

Il servizio possiede analisi, revisione, validazione e trasformazione; domain espone soltanto contratti; admin visualizza il piano e invia decisioni. Salvataggi locali pendenti vanno completati prima di aprire il piano. Cambiamenti concorrenti richiedono ricaricamento del piano. Le riserve esistenti bloccano l'eliminazione.
