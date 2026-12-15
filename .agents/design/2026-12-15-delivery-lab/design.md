# Simulazione di cucina e consegne

## REQUIREMENTS
Rischio standard. Ricerca locale per Andrea, nessuna mutazione di prodotto. A parità di arrivi, distinguere capacità per ordine, forno a lotti, rider con rientro e abbinamenti. Confrontare prima a promesse fisse, poi ipotesi da 30 e 60 minuti. Un carrello da sette non può occupare un posto pizza. Due giri dello stesso rider non si sovrappongono. Un nuovo arrivo non cambia una lavorazione iniziata. Cambiare il futuro lascia invariato il prefisso. Ritiri senza ora restano visibili nel carico, esclusi dalle misure su promesse. Nessun vantaggio commerciale desunto dallo storico.

## CONTRACT_DESIGN
Solo utente locale autorizzato, due CSV nel percorso esterno. Chiave giorno di ricezione e progressivo, intestazioni comuni identiche, dettagli completi e quantità positive. Rifiutare input incoerenti prima della pubblicazione. Output HTML autonomo pseudonimizzato, mai indirizzi, note o coordinate vere. Creazione senza sovrascrittura fuori dal checkout, file temporaneo completo e pubblicazione atomica senza sostituire risultati concorrenti. Su errore verificare il percorso e scegliere un nuovo file. Nessuna chiamata di rete, scrittura sul gestionale o accesso MCP. Nessun effetto su carrelli, pagamenti, ordini o assegnazioni.

## INTERNAL_DESIGN
Scripts locali Python senza dipendenze, replay cronologico a eventi, proiezione geografica sintetica ripetibile e scenari di sensibilità. Separare ipotesi da osservazioni. Verificare su fixture sintetiche e campione esterno. Il piano è sperimentale, il servizio autorevole resta checkout-api. La promozione nel checkout richiede specifica critica separata, decisioni su promesse e riserve, prove di concorrenza e collaudo pilota.
