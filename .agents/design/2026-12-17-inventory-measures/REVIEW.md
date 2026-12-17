# Verifica locale

Rischio critico. Le prove indipendenti includono consegna e conteggio sulla stessa giacenza, duplicati, isolamento, replay e conflitti tra sessioni, riserve concorrenti e dosi di tre decimali.

La revisione indipendente e specialistica ha rilevato conversioni incomplete di impasti, pane e personalizzazioni, perdita di focus nelle dosi condivise, sostituzioni di ingredienti con unità diverse, un percorso di modifica dal profilo, il limite cumulativo di importazione e l’arrotondamento delle quote di gruppo. Correzioni riesaminate dai revisori. La seconda verifica ha richiesto la conservazione di null nelle sostituzioni e il blocco del passaggio a scorta ignota con riserve attive. Entrambe corrette e ricontrollate.

PostgreSQL 18 locale, migrazione e contratto verificati. Test di dominio, servizio, SDK MCP, due pool SQL, admin e pilota eseguiti localmente. Il pilota ha superato nove prove individuali e due di consegna su una copia di verifica separata per spazio disco. Le ultime due correzioni sono coperte anche dalle prove mirate di servizio. Nessuna attestazione di pubblicazione o di lettura multimediale nativa nei client.

La suite browser dedicata ha superato sette casi di Magazzino, impasti e extra. I revisori hanno verificato anche il client pubblico Claude, vincolato alla sessione e al callback operatore. Le 17 prove OAuth su PostgreSQL includono lo scambio PKCE per Claude e il rifiuto di callback o client errati. Nessun accesso da un account reale Claude è implicito.
