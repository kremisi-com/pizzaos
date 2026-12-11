# Requisiti

- Il gestore può classificare soltanto clienti collegati alla sede autorizzata. Un account può essere in entrambe le liste, con valori iniziali falsi. Un'altra sede può assegnare valori indipendenti.
- I tag hanno un'identità stabile e un nome scelto dal gestore. Rinominare un tag conserva i clienti associati. Eliminarlo rimuove le sue associazioni e conserva le selezioni delle campagne già salvate. I filtri della campagna selezionano clienti espliciti e l'invio continua a ricontrollare i consensi.
- Blacklist rifiuta i nuovi pagamenti in contanti. Un totale a zero si conferma senza provider. Un cliente aggiunto alla lista dopo l'ordine in contanti non può richiedere nuove aggiunte. Nel gruppo il saldo è online se l'organizzatore è in Blacklist o se deve ancora coprire una quota positiva di quel cliente.
- Goldenlist abilita i prodotti riservati pubblicati soltanto nell'ordinazione individuale. L'ospite, il cliente ordinario e il gruppo vedono il catalogo pubblico. Conferme, foto, promozioni e riferimenti a componenti applicano la stessa regola. Gli ordini già ammessi restano recuperabili.
