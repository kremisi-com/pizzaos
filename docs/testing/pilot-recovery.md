# Verifica e recupero del pilota

Il responsabile del rilascio usa il run GitHub Actions su main e i progetti del team Vercel già configurato. Production indica il target Vercel del pilota test. La verifica locale di sola lettura si avvia con `node scripts/pilot-online.mjs`. Non invia credenziali, ordini, OTP o pagamenti. Non sostituisce le prove con provider.

## Evidenze

Prima della migrazione il workflow richiede target e alias coerenti, stessa revisione e stesso identificativo di tentativo sui quattro progetti, oltre agli smoke. I deployment precedenti all'introduzione dell'identificativo sono ammessi solo se il campo manca su tutti e quattro. La pubblicazione ricontrolla la coerenza prima delle promozioni. Se main avanza durante le promozioni, si completa la sequenza già iniziata e si nega la conferma della revisione superata.

La fase di pubblicazione registra gli ID candidati, i quattro target e i cinque alias letti prima e dopo, lo SHA precedente se coerente e lo SHA verificato solo dopo schema, smoke e confronto degli ID. Il riepilogo del job e l'artefatto release del run (30 giorni) contengono esclusivamente identificativi, domini e risultati. Identificare l'ultima versione funzionante dall'ultimo run riuscito con fase verificata e lettura finale completa. Prima del primo run con queste prove verificare manualmente target, alias, versione e smoke. Il semplice stato precedente non certifica la salute.

## Interruzione o risposta incerta

1. Sospendere nuove integrazioni durante il recupero. Verificare anche la presenza di run in coda. Non ripetere una promozione senza rileggere Vercel. Se manca il riepilogo, usare la cronologia dei quattro progetti e il commit del run.
2. Confrontare in Vercel i target Production di pizzaos-api, pizzaos-admin, pizzaos-client e pizzaos-landing con i domini api, admin e rider (entrambi su admin), client e www di pizzaos.app. Collegare ogni ID al relativo SHA Git. Una lettura nulla resta incerta. Attendere la conclusione delle operazioni in corso e rileggere prima di scrivere.
3. Se ogni ID corrisponde alla candidata, controllare lo schema con il contratto di quella revisione e ripetere gli smoke. Registrare separatamente l'accettazione manuale. Un run fallito resta tale. Se nessuna promozione è avvenuta e la causa è risolta, rilanciare il workflow completo dalla main attuale.
4. Se la versione è mista, bloccare il rilascio ordinario. Verificare compatibilità API e schema attuale della versione da ripristinare con `pnpm --filter @pizzaos/checkout-api schema:verify` dal suo checkout in ambiente autorizzato, confrontando anche le migrazioni applicate, i dati e i contratti fra versioni. Non usare il solo controllo dello schema come prova di compatibilità semantica. In caso di dubbio mantenere il blocco e preparare una correzione in avanti tramite PR.
5. Solo dopo compatibilità dimostrata e autorizzazione al ripristino, rileggere i target e interrompere se cambiati. In Vercel selezionare il deployment verificato per ogni progetto divergente e ripristinarlo tramite Instant Rollback se disponibile. Controllare prima le superfici frontend e poi l'API se compatibile con entrambe le versioni. Verificare target e alias dopo ogni operazione. Se manca un deployment compatibile, coordinare il completamento della candidata corretta tramite i deployment già preparati, previa verifica di main, schema, team, progetto, SHA e stato READY. Mai annullare automaticamente migrazioni o ritentare operazioni incerte.
6. Rileggere i nove collegamenti e lo schema, eseguire gli smoke e verificare i percorsi interessati. Conservare SHA, ID, orari e risultati. Riprendere le integrazioni solo dopo riconciliazione.

## Monitoraggio

Confrontare durata, conclusione, tentativi e job dei run sulla stessa classe di cambiamenti con `gh run list -w pilot-release.yml --json databaseId,headSha,startedAt,updatedAt,conclusion,attempt` e `gh run view <id> --json jobs`. Il campione iniziale dei tre successi del 16 dicembre era di 14m46s, 17m07s e 15m46s. La cache Vercel conserva lavoro tra build forzate. Non si riutilizza un deployment di un altro SHA. La simulazione delle build evitabili resta diagnostica. Il controllo delle dipendenze riguarda le nuove introduzioni. Le PR Dependabot richiedono revisione separata.
