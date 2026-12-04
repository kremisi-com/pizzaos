# Contratto pubblico
Vincolo approvato prezzi: changes.recommendedDoughId su pizza usata in qualunque fase o contenuto incluso di Menu/Box del pubblicato -> invalid_input, batch interamente rifiutato. Nascondere il relativo controllo; pairingProductIds resta ammesso. Nessuna modifica alle regole economiche esistenti dei Menu/Box.
Tipi in @pizzaos/domain:
type IngredientPreparation = "in_cooking" | "post_cooking" | "separate";
IndividualIngredient.preparation?: IngredientPreparation;
IndividualProduct.ingredientPreparation?: Record<string, IngredientPreparation>;
PizzaEntry.ingredientPreparation?: Record<string, IngredientPreparation>;
IngredientChanges.preparation?: ExpectedChange<IngredientPreparation>;
Omissione ingrediente = in_cooking. Omissione mappa ricetta = nessuna deroga; chiave assente eredita valore abituale corrente. Una scelta esplicita salva la modalità anche se uguale all'abituale. Null e valori diversi non validi. Mappa ricetta solo ID presenti nella ricetta inclusa, non dosi/impasti tecnici; mantenere nelle proiezioni pizza senza riscrivere altre ricette.
export interface PublishedProductSuggestionsMutation {
 menuId: string; productId: string;
 changes: {
  recommendedDoughId?: ExpectedChange<string | null>;
  pairingProductIds?: ExpectedChange<string[]>;
 };
}
MenuAdminApi.updatePublishedSuggestions?(storeId: string, mutation: PublishedProductSuggestionsMutation): Promise<MenuWorkspace>;
Capability opzionale per vecchi adapter/demo; fornita nel runtime operativo. Contratto server MenuOperations.updatePublishedSuggestions(actor, storeId, mutation): Promise<MenuWorkspace>.
HTTP PATCH /v1/pilot/stores/:id/menu-admin/published-suggestions
Owner checkout-api, unità atomica: una mutazione suggerimenti su prodotto pubblicato e relativa sorgente pizza/proiezione + revisione workspace. Permessi operatore sede nel commit. menuId identifica pubblicazione attesa; expected per soli campi presenti. Campi omessi preservati; recommendedDoughId null elimina; pairing [] elimina. Chiavi sconosciute/duplicate/autoreferenze/impasti non ammessi invalid_input, expected discordanti revision_conflict. Array ordinati significativi; ordine chiavi oggetto irrilevante. Le bozze non cambiano. Impasto ID è ID sorgente pizzaCatalog; per pizza senza sorgente usare identità sourceId dell'opzione impasto ammessa. Non cambiare standard/defaultSelections. Nessuna scrittura di prezzo, quantità, immagini, allergeni.
Reconcile client rilegge workspace: menu/prodotto sostituiti -> conflitto; desired tutti presenti -> confirmed; expected tutti presenti -> unapplied; altrimenti conflitto. Non reinvia prima della lettura.
