# Disegno interno

Generalizzare il risolutore esistente nel dominio: regole con default una scelta per Menu, conteggio totale per gruppo Box, unicità coppia gruppo/prodotto, aggregazione quantità e null. Risolvere inclusi e alternative con lo stesso helper della ricetta figlia; impedire nidificazione. Validare quantità, campi ammessi e riferimenti nel servizio; calcolare estremi prezzo per cardinalità anche facoltativa, ripetizioni e variazioni negative.

Rendere la proiezione pubblica consapevole della cardinalità minima e dei prodotti inclusi, preservando policy scorte e dosi private. Quote/checkout usano lo stesso ramo per Box/Menu. Ordinamento canonico delle selezioni per gruppo/prodotto e quantità nella normalizzazione/fingerprint. Snapshot/email mostrano quantità.

La disponibilità cerca una composizione minima effettiva sulla scorta aggregata, con pruning per risorsa e memoizzazione degli stati falliti: alternative e gruppi non riutilizzano la stessa giacenza. Le scelte non sono assegnate definitivamente in modo greedy. I null seguono la semantica del risolutore canonico. Accumulazione e limiti monetari usano BigInt locale, con conversione finale soltanto entro l'intervallo sicuro del contratto numerico. I Prodotti ordinari conservano food/allergens espliciti; Pizza/Panino ricalcolano dopo le rimozioni.

Admin: riutilizzare selezione catalogo dell'editor Menu per gruppi Box con campi quantità dedicati; sostituire composizione Magazzino con riferimenti. Riepilogo da prodotti correnti. Vecchia Box mostra dati senza convertirli; pulsante con conferma azzera solo composizione precedente conservando contenuti commerciali.

Client: configuratore Box dedicato alla selezione multipla, riutilizzando scheda figlia Menu e relativi prezzi/ricette. Anteprima singola scelta imposta min/max=1 e quantity=1 ed esclude inclusi, in modo indipendente dalla cardinalità finale. Recupero filtra riferimenti/rimozioni non più validi, conserva quantità fuori regola da correggere esplicitamente. Carrelli, storage, riepiloghi e checkout riconoscono entrambe le composizioni.

Checklist: [x] catalogo soltanto [x] regole quantità [x] inclusi [x] prezzi [x] ricette/null [x] personalizzazioni [x] API [x] disponibilità [x] admin [x] client [x] persistenza/riepiloghi [x] legacy [x] regressioni Menu [x] documentazione [x] verifica browser. Commit/push dei soli cambi della richiesta dopo la revisione finale dell'indice Git.
