# Riesame locale — 2 dicembre 2026

## Approvato e implementato

Scelta impasto nelle pizze delle fasi Menu e scelte cliente Box. Consigliato/standard incluso; supplementi positivi dal listino, nessuna riduzione. Contenuto fisso Box invariato. Incluso esaurito: scelta alternativa esplicita, senza fallback. Contratto, draft, identità righe, preventivi, gruppi, scorte e snapshot conservano la scelta.

Test di contratto scritti da agente indipendente dai dettagli implementativi: dominio e HTTP. Specifiche correnti e registro decisioni allineati; nessun DDL e nessuna nuova configurazione admin.

## Verifiche completate

- Dominio e documentazione repository: 156 test superati, inclusi 24 casi indipendenti sugli impasti. Typecheck e lint del dominio superati.
- Client: 421 test superati, inclusi cinque casi del nuovo configuratore/draft. Lint e typecheck superati.
- Build di produzione client superata con directory isolata `.next-meal-dough-build`.
- Servizio: 12 test dedicati di accettazione e nove test HTTP indipendenti superati; regressione dei tipi prodotto aggiornata e superata. Verificati prezzo autorevole, consumi, snapshot, gruppo, fingerprint, idempotenza, recupero dallo storico e salvataggio configurazione operatore.
- Typecheck, lint e build Nitro del servizio superati.
- Confini architetturali e relativi quattro test superati; nuovi collegamenti locali della documentazione risolti.
- Browser mobile Menu e Box: uno scenario superato fino al preventivo autorevole, con scelta impasto, supplemento +1,50 euro rispetto al consigliato, annullamento, ricaricamento carrello e quantità ripetute. Usata configurazione locale ignorata `.codex/meal-dough-playwright.config.ts`, porte 3931/3932/3934 e directory isolate, perché le porte standard erano impegnate da un'altra attività. Screenshot Menu/Box in `test-results/meal-dough-final`, ispezionati visivamente; totali 12 e 14 euro coerenti con il servizio.

Le prime prove browser hanno corretto soltanto ID fixture in conflitto e il comando del test sui radio visivamente nascosti, prima dell'esecuzione isolata riuscita. Non sono state introdotte modifiche di prodotto per aggirare i test.

## Limiti dell'ambiente

Il comando completo del servizio ha superato 1.013 test e saltato 59 test; quattro suite terminano in errore di setup perché manca `PIZZAOS_TEST_DATABASE_URL` per `pizzaos_individual_test`: `postgres-read.contract`, `benchmarks/read-getters`, `realtime/http.contract`, `realtime/repository.contract`. Non sono errori di asserzione della funzionalità. Il database dedicato non è configurato e Docker Desktop non ha un daemon attivo. Il gate web completo con PostgreSQL 18 non è attestato.

Nessun deploy, nessuna prova online e nessuna modifica a database esterni effettuati. Le evidenze locali non rinnovano le precedenti verifiche online.
