# Contratti pubblici

Da esportare da @pizzaos/domain in ingredient-removal.ts:

```ts
interface IngredientRemovalTarget {
  id: string; menuId: string; menuName: string; published: boolean;
  name: string; productNames: string[]; replacementOnly: boolean;
}
interface IngredientRemovalPlan {
  revision: string;
  ingredient: IndividualIngredient;
  replacements: IndividualIngredient[];
  targets: IngredientRemovalTarget[];
}
interface IngredientRemovalRequest {
  revision: string;
  choices: { targetId: string; replacementId: string | null }[];
}
interface IngredientRemovalApi {
  previewIngredientRemoval(storeId: string, ingredientId: string): Promise<IngredientRemovalPlan>;
  removeIngredient(storeId: string, ingredientId: string, request: IngredientRemovalRequest): Promise<IndividualStore>;
}
```

Servizio createOrderingService: capability ingredients con preview(actor, storeId, ingredientId) e remove(actor, storeId, ingredientId, request), firme equivalenti alle API con actor come primo argomento. Può essere opzionale nel contratto OrderingService per fixture prive della capability; l'implementazione reale la fornisce sempre.

UI: IngredientRemovalDialog esportato da apps/admin/src/features/individual-ordering/components/ingredient-removal-dialog.tsx, props {api: IngredientRemovalApi; storeId: string; ingredientId: string; onRemoved: (store: IndividualStore) => void; onClose: () => void}. Modal accessibile con titolo «Elimina ingrediente», pulsante «Conferma eliminazione» e «Annulla». Controlli per ogni target denominati «Azione {name}» (valori "", "remove", "replace") e «Sostituisci in {name}» (valore ID). GET non modifica dati; POST verifica tutti i vincoli nella stessa transazione. Piano non contiene implementazioni o path interni. Revisioni opache, da ritrasmettere.
