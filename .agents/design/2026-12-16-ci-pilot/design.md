# CI e rilascio del pilota

Rischio critico. Estende il coordinamento del 4 dicembre. Nessuna nuova capacità di prodotto o esposizione MCP.

## Requisiti e accettazione indipendente

Una task parte da origin/main in un checkout isolato. Due PR valide separatamente ma incompatibili insieme non possono entrambe integrarsi. Una nuova revisione invalida i controlli precedenti. Un errore o un controllo omesso blocca la coda. Nessuna credenziale del pilota in PR. Un dispatch su un branch non pubblica.
Quattro progetti pronti non bastano se uno dei cinque domini risponde con contenuto errato o punta altrove. Simulare risposta persa prima e dopo ciascuna promozione, schema incompatibile, lettura indisponibile e candidata superata. Nessun nuovo tentativo alla cieca.

## Contratto

GitHub governa la scrittura atomica di main con PR pronta, revisione attesa, controlli della coda e squash, senza bypass ordinari. Solo task autorizzate possono richiedere l'integrazione. La modifica dei controlli è amministrativa. Verificare lo stato remoto dopo ogni esito incerto.
Solo il workflow serializzato su main usa Production per il pilota test. La migrazione resta separata. Ogni promozione Vercel modifica un progetto, senza transazione fra progetti. Registrare prima i target e gli alias, verificare la candidata e lo schema, rileggere dopo la pubblicazione. Esiti mancanti o divergenti bloccano la conferma. Recupero applicativo solo dopo riconciliazione e prova di compatibilità. Mai annullare automaticamente migrazioni.

## Disegno interno

Riutilizzare i job web e API su PR, merge_group e main. Verifica aggregata esplicita, annullamento limitato alle revisioni PR. Abilitare i vincoli dopo la prova dei job. La prima integrazione installa i workflow necessari alla coda. Il controllo online usa GET senza sessione e confronta gli alias con gli ID attesi. Conservare solo diagnostica selezionata. Separare le evidenze di test, merge, pubblicazione e smoke.
