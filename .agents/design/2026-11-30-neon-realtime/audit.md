# Audit della base bf36bff

15rilievi distinti: 3incoerenze attuali,1sottoscelta aperta,7limiti/compromessi tecnici-operativi,4debiti di verifica/tracciabilità. 87decisioni numerate (82decise,4rinviate,1da validare) non equivalgono a87debiti. Sostituzioni esplicite non sono conflitti attuali.

| ID | Riscontro | Trattamento |
|---|---|---|
| A01 | AGENTS client vieta draft operativo locale e non riflette port live approvati | allineare istruzioni |
| A02 | flusso mantiene storico/checkout inline insieme a route dedicate | conservare regole correnti |
| A03 | gruppi scelta nascosti admin conservati nel catalogo;2occorrenze online | bonifica selettiva |
| A04 | autosave perde coda allo smontaggio | conferma uscita approvata |
| A05 | candidata/puntozero/evidenze datati | nuova matrice prove |
| A06 | approvazioni recenti in prosa e sostituzioni non strutturate | indice regole correnti |
| A07 | worker zero/stopped nell'ultima evidenza | workflow on-demand |
| A08 | nove poller e tre EventSource paralleli | revisioni push |
| A09 | eventi non coprono pubblico/gruppo guest/wallet/email/rider | scope e grant espliciti |
| A10 | snapshot globale/lock anche letture/riscrittura intera | estrazione mirata e benchmark |
| A11 | crescita storico/eventi/outbox non paginata | dataset accettazione/debito residuo |
| A12 | GET gruppi avvia tick globale | letture senza riconciliazione |
| A13 | errori Stripe gruppo assorbiti senza diagnostica | diagnostics esistente |
| A14 | E2E default seleziona host non avviati:9/17test | selezione esplicita |
| A15 | gate comune frontend non versionato nel repo | gate candidata |

Cloud: PG17.12/realtime off, autosuspend0, regione aws-eu-central-1. Migrazione PG18 e suspend300 approvate. Get progetto Vercel404 nella ricognizione: worker cloud corrente non riconfermato. Baseline architecture4test e documentazione3passati; Playwright solo --list. Nessuna nuova certificazione browser/provider. Demo isolate, gruppi senza deadline, rider manuale e capacità commerciali escluse non sono bug del perimetro sandbox.

