# Verifica della pianificazione

Rischio critico per la promessa al cliente, gli importi e la concorrenza. I criteri sono in [design.md](design.md).

## Revisione

La revisione di accettazione, quella indipendente e quella specialistica hanno evidenziato casi di saturazione, riserve e aggiunte pendenti, sovrapposizione di turni e rientro, cambio di regole, perdita di risposta e disponibilità del preventivo. Corrette le anomalie confermate. Al riesame delle correzioni non restano rilievi bloccanti.

Le prove aggiuntive includono due clienti con ingredienti disgiunti e finestre sovrapposte su pool PostgreSQL distinti, lavoro già avviato, indisponibilità parziali, cambio di stato del rider, prezzo del gruppo con anticipo, suggerimento più tardi senza alterare la prima disponibilità e distinzione tra fascia normale e flessibile.

## Evidenza locale

- Typecheck e lint di dominio, API, Admin e client, controllo architetturale e build di API, Admin e client.
- 60 test mirati con PostgreSQL locale, controlli dei registri MCP e del selettore orari. Aggiornata solo l’impronta del contratto degli ordini nel registro operatore.
- Browser con pnpm e2e:pilot (9 prove), operational-board (4) e checkout-timing (3). Verificati eccezione per data con ricaricamento e ripristino, promessa da 60 minuti e sconto configurato al 7%.

Queste prove usano dati di test. Non misurano i tempi su strada, la qualità delle proposte in servizio o il risultato di un deploy. Il simulatore storico rimane separato.
