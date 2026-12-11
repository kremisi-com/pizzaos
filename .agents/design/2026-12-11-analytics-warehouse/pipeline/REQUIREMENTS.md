# Acquisizione e pubblicazione

- Un ordine completato e la sua vendita compaiono solo dopo il commit. Un retry dello stesso dato non incrementa ordini o vendite. Un rimborso confermato da 800 centesimi su una vendita originaria da 1700 modifica il giorno originale a 900 senza modificare quantità o numero di ordini.
- Una riga di un ordine di gruppo riporta la quantità acquistata una sola volta. Le quote individuali non sono comande. Una fascia riporta la capacità osservata e le comande inoltrate con fascia assegnata.
- Uno storico privo di data terminale attestata non diventa una vendita datata a creazione. Un reset del pilota ritira aggregati e lavoro della precedente generazione.
- L'indisponibilità del database analitico non entra nel percorso sincrono di checkout. La ripresa da import duplicato, interruzione e arrivo tardivo ricostruisce le stesse somme.
