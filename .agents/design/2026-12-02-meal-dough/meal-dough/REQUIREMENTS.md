# Requisiti osservabili

1. Solo pizze nelle fasi Menu o scelte cliente Box consentono il cambio impasto. Contenuto fisso Box, panini e altri prodotti mantengono le regole correnti.
2. Consigliato incluso, oppure standard se manca il consiglio. Supplemento max(0, prezzo scelto - prezzo incluso), usando il listino pubblicato. Menu base 1000, variazione pizza 50, incluso 100, scelto 250: totale 1200. Scelto 0: totale 1050. Nessun prezzo singolo della pizza viene sommato.
3. Le quantità Box moltiplicano supplemento e ricetta; le ripetizioni nello stesso gruppo condividono l'impasto. Fasi/gruppi diversi sono indipendenti.
4. La scheda personalizza scelta mostra impasti e supplementi, aggiorna ingredienti/allergeni/prezzo; conferma aggiorna il genitore, chiusura scarta. Nessun cambio formato o extra.
5. Se l'impasto incluso è esaurito ma altri sono disponibili, la pizza è selezionabile; conferma Menu/Box bloccata fino a scelta esplicita di un impasto disponibile. Nessun fallback automatico. Scelte salvate rimosse/esaurite restano da correggere, preservando note e altre scelte.
6. Scelta e supplemento sopravvivono a carrello, reload, gruppo, riordino e snapshot comanda. Impasti diversi non si fondono nella stessa riga.
7. Prezzo, ricetta, allergeni e riserve sono autorevoli nel servizio. Rifiutare impasti estranei/non ammessi, campi malformati e impasti su non-pizze.
8. La disponibilità del Menu/Box considera tutte le ricette impasto possibili e le scorte condivise, senza contare due impasti come due prodotti distinti. Se nessuna composizione minima è realizzabile non è ordinabile.
9. Le righe precedenti senza impasto esplicito mantengono la risoluzione automatica. Nuove scelte salvano esplicitamente l'impasto incluso quando utilizzabile. Le prove locali non attestano un deploy.
