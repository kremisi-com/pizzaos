# Requisiti osservabili

- Una bozza pizza valida è salvata quando Olive extra costa 1,00 €. Un altro operatore porta il prezzo a 1,50 €, dose null e allergene Latte. L'operatore richiede l'anteprima alla revisione menu corrente: riesce e restituisce l'impatto promozioni, usando il catalogo corrente senza richiedere un salvataggio prima della revisione visiva.
- L'anteprima non modifica bozza salvata, pubblicato, revisione menu/promozioni, ingredienti, offerte o ordini. Annullare la conferma resta senza scritture. Ripetere l'anteprima non modifica dati.
- Permessi operatore, sede, ID bozza esistente e revisione menu sono verificati come prima. Un utente estraneo e una revisione superata sono rifiutati senza scritture.
- Il catalogo resta valido per pubblicazione. Un prezzo extra mancante resta bloccante; zero è valido e dose null resta ammessa secondo il contratto corrente. Non rendere pubblicabile una bozza invalida.
- L'anteprima non pubblica o salva automaticamente. La chiamata di pubblicazione diretta su una bozza con firma extra ancora superata continua a essere rifiutata. Il flusso admin alla conferma salva esplicitamente la bozza aggiornata, ricontrolla l'impatto e pubblica con le revisioni attuali, come già previsto.
