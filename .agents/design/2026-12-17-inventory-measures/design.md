# Magazzino e importazione MCP

Rischio critico per persistenza, ordini e scritture concorrenti.

## Requisiti e prove indipendenti
Ogni ingrediente senza unità equivale a pz. 4 kg consentono 40 dosi da 100 g e nessuna quarantunesima. Riserva all'ordine, rilascio all'annullamento, consumo al completamento una volta sola. Conservare null e policy zero. Anche 0,5 pz è valido. Rifiutare perdite di precisione, unità incompatibili in ricetta e cambi con riserve attive. Convertire anche bozze, menu pubblicato ed extra, confermare prima di reinterpretare i numeri fra dimensioni diverse.

Da 1,250 kg con 750 g la consegna dà 2 kg, il conteggio 0,750 kg. Una consegna senza giacenza iniziale nota richiede prima un conteggio. Le righe omesse sono intatte. Due sessioni con la stessa anteprima non possono caricare due volte o duplicare Farina. Un conteggio sotto riserva, una conferma mancante o una sede non autorizzata non modifica alcuna riga.

## Contratto e disegno
Il dominio condivide quantità a tre decimali e aritmetica in millesimi. Checkout API autorizza l'operatore per sede e valida in transazione stato, unità attesa, ricette e riserve. Admin conserva le bozze nel lifecycle esistente, separa il cambio unità dalle scritture pendenti, ferma conflitti e riconcilia risposte incerte prima del retry. Assenza lascia invariato il campo, null indica scorta o dose ignota. Prezzi e ordini rimangono interi.

MCP indipendente dal client. inventory_read, inventory_import_preview, inventory_import_apply, inventory_import_status. Il client interpreta i media e propone righe strutturate. Anteprima vincolata ad attore, sede, dati e stato atteso, applicazione confermata atomica con ricevuta persistente per richiesta. Verificare sempre autorizzazione, impedire riuso con payload diverso e rileggere dopo esito incerto. Nessun media, credenziale o istruzione letta da etichette nel comando di scrittura.

## Accesso operatore da Claude
Rischio critico per identità. Il client pubblico preregistrato pizzaos-claude usa il solo callback https://claude.ai/api/mcp/auth_callback, PKCE S256, consenso esplicito, vincolo alla sessione e ai permessi correnti come Codex. Negare callback alternativi, gettoni senza sessione e accesso al servizio cliente. Verificare consenso, scambio e rifiuto del riuso su altro client. Nessuna registrazione dinamica né ampliamento dei domini abilitati per i metadati remoti.
