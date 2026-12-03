# Pane e impasti comuni dei panini
Approvato da Andrea il 3 dicembre 2026. Configurazione comune per bozza menu e pubblicazione: nessuna scelta, pani dedicati dal Magazzino, impasti pizza. In modalità pizza si usano standard e formato pizza standard, senza selezione formato. Scelta anche nei Menu/Box; contenuti fissi automatici. UI coerente con gli impasti esistenti. Assenza configurazione conserva comportamento corrente. Le modalità inattive conservano i dati.

## Ownership
Domain possiede contratti e risolutori; checkout-api validazione, persistenza, disponibilità e proiezioni; admin configurazione; client selezione. Nessuna dipendenza tra app.

## Economia e ricette
Prezzo del panino include standard; alternativa singola applica differenza, Menu/Box differenza non negativa. Pane dedicato consuma una unità; impasto pizza consuma unità formato standard. Nessuna rimozione pane fra ingredienti, nessun doppio consumo: ricetta base con voce pane già presente richiede correzione esplicita, senza cancellazione automatica. Configurazione inattiva non impone questa restrizione.

## Verifica
TDD con agente test indipendente da INTERNAL_DESIGN e implementazione. Test dominio, servizio HTTP, UI admin/client e browser completo. Local verification separata da online; nessun deploy previsto. Preservare modifiche preesistenti e committare soltanto il lavoro corrente.
