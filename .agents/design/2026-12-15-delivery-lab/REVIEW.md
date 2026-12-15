# Verifica locale

Rischio standard. Decisione MCP differita, esclusivamente ricerca locale su dati privati, nessun accesso da strumenti cliente o operatore. Il contratto operativo resta invariato.

- Nove test con fixture sintetiche, compreso stress deterministico su 60 arrivi con verifica dei prefissi, vincoli e turni. Ruff e controllo del formato.
- Revisione indipendente con tre rilievi confermati. Corrette la giornata dei ritiri imputati dopo mezzanotte, la pubblicazione tramite percorsi collegati e la chiave giorno con date equivalenti. Aggiunte regressioni e riesame positivo.
- Replay locale di due CSV esterni, sei strategie su venti geografie. Confronto separato per uno, due e tre rider e due capacità del forno. Dati e risultati restano fuori da Git.
- Chromium locale a 390 e 1440 pixel, avvio e pausa, selezione di giorno, geografia, strategia e scorrimento temporale. Nessuna prova del pilota, nessuna variazione al percorso operativo, al rilascio o ai registri MCP.
