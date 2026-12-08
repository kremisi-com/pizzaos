# Implementazione

Il parser puro legge intestazioni e righe e restituisce ordini tipizzati. Il componente avvia il file picker e applica il risultato solo per l'ultima lettura corrente. Il reducer trasforma il batch in tappe con finestre esatte e conserva i parametri. L'allocatore degli ID salta quelli occupati.

- [x] Validazione completa prima della sostituzione.
- [x] Coordinate, ID, orari e ordine del file conservati.
- [x] Risultati tardivi ignorati e reset operabile.
- [x] Artefatto CSV con i dodici ordini verificato con lo stesso parser.
