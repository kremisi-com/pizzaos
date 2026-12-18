# Unità e Quantità AI

## Requisiti critici

Nel Magazzino operatore, accanto ad Allergeni AI. Stessa selezione anche multipla, revisione modificabile, verifica per riga e conferma esplicita. Una proposta incerta non modifica dati. Chiudere prima della conferma non scrive. Il modello stima una dose per prodotto, mai la scorta. Con 2 kg e proposta 100 g, mostra e salva 2000 g e 100 g. Con 2 pezzi e proposta 100 g, l’operatore deve digitare la scorta in g. Zero e null restano tali. La modifica alla proposta annulla la verifica. L’impasto per formato mantiene la logica esistente.

## Contratto

POST inventory/quantity-suggestions di checkout-api per operatore della sede, da 1 a 20 ID distinti. Invio al provider di soli nomi canonici indicizzati, consumo registrato. Risposta per ID e nome, quantità positiva in unità ammessa oppure null. Nessuna modifica inventario. PUT inventory atomico per le sole righe verificate. Nome, unità e dose attesi, in caso di cambio unità anche revisione e coppia scorta attesa/nuova. Le quantità finali sono nella nuova unità. Rifiutare conversioni inesatte, cambi con riserve o dati superati senza effetti parziali. Stessa unità preserva scorte concorrenti. Omissione conserva dati indipendenti. Nessuna dose nulla nelle proposte confermate.

## Disegno interno

Riutilizzare dialogo di revisione, provider OpenAI e conferma Magazzino. Batch successivi solo a finestra attiva. Le risposte tardive non cambiano sede o editor. Dopo risposta incerta rileggere i campi esplicitamente inviati prima di riprovare, preservando la bozza e le precondizioni iniziali. Conflitto su una riga verificata blocca l’intero salvataggio. Verifiche su API, parser, aggiornamento concorrente, risposta persa, browser desktop e mobile con proposte simulate.

## Impasti per formato

Per un cambio incompatibile le dosi esistenti dei formati del pubblicato e delle bozze vengono proposte nella nuova unità a partire dalla stima per prodotto e dalle proporzioni note. L'operatore può tenere o modificare ogni suggerimento. Il comando include tutte le coppie menu/formato con quantità attesa e finale positiva. Il servizio verifica l'insieme e i valori prima di applicare le dosi anche alle opzioni generate e al pane pizza. Valori mancanti restano ignoti. Una risposta incerta richiede anche il confronto con l'area menu.

## Revisione esplicita delle quantità

Solo Unità e Quantità AI. Ogni riga parte senza scelta. Verificato usa la proposta, Non verificato conserva i valori. Le scelte sono esclusive. Prodotti Verificati approva soltanto proposte valide ancora indecise, comprese quelle identiche che non generano scritture. Una modifica revoca l’approvazione. Le esclusioni esplicite restano escluse dalla selezione massiva. Le righe incerte o incomplete possono essere escluse. Su 123 righe con 120 scelte, 3 mancanti disabilita la conferma. Nessuna modifica effettiva chiude senza inviare scritture.

Contratto invariato. Solo alla conferma l’operatore invia alla sede un unico InventoryMutation con le modifiche approvate e le precondizioni iniziali. Righe escluse omesse, nessun azzeramento implicito. Restano le protezioni su scorte incompatibili, formati, riserve, conflitti, cambio sede e risposte perse. Una riga approvata superata blocca il lotto. Verificare su desktop e mobile con proposte simulate, senza cambiare Allergeni AI.
