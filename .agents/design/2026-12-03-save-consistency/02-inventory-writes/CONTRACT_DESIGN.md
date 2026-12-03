# Contratti pubblici della fase 02

Affinamento del piano approvato: il form può accodare modifiche a più ingredienti prima di ricevere una risposta. Un unico comando batch mantiene l'atomicità, evitando applicazioni parziali fra singole chiamate. Non richiede una nuova lettura prima di scrivere.

```ts
import type { IndividualIngredient, IndividualStore, MenuFoodInformation } from "@pizzaos/domain";
type ExpectedChange<T> = { expected: T; value: T };
type InventoryExtraDetails = Omit<NonNullable<IndividualIngredient['extra']>, 'order'>;
interface IngredientChanges {
  name?: ExpectedChange<string>;
  stock?: ExpectedChange<number | null>;
  food?: ExpectedChange<MenuFoodInformation>;
  extra?: ExpectedChange<InventoryExtraDetails | null>;
}
interface InventoryMutation {
  updates: readonly { ingredientId: string; changes: IngredientChanges }[];
  creations: readonly IndividualIngredient[];
  extraOrder?: readonly { ingredientId: string; expected: number | null; value: number }[];
}
interface InventoryApi {
  /** Tutte le precondizioni e invarianti verificate nella stessa transazione. */
  saveInventory(storeId: string, mutation: InventoryMutation): Promise<IndividualStore>;
}
type StoreProfileInput = Omit<IndividualStore, 'ingredients' | 'products' | 'menu'>;
interface StoreProfileApi {
  /** Conserva ingredienti, prodotti e menu correnti; usa la revisione sede attuale. */
  saveProfile(store: StoreProfileInput, addressConfirmation?: string): Promise<IndividualStore>;
}
```

Port server: `service.inventory.save(actor, storeId, mutation)` e `service.profile.save(actor, store, confirmation?)`; i metodi server ricevono l'attore verificato. Le capability sono disponibili sul servizio reale; i fixture senza feature possono ometterle. I port browser vengono esportati dall'entry point domain e implementati dall'adapter admin.

HTTP: PUT `/v1/pilot/stores/:id/inventory`, body InventoryMutation; PUT `/v1/pilot/stores/:id/profile`, body StoreProfileInput con addressConfirmation opzionale. Identità e sede autorizzate su ogni richiesta; le route non sono esposte sul dominio rider/cliente. La lettura resta `catalog`. Risposta IndividualStore canonica operatore; il frontend conserva modifiche locali accodate. I token operatore non sono pubblici.

Omissione = nessuna modifica; null esplicito solo dove ammesso. food assente è equivalente a `{contains:[],mayContain:[]}`; non generare modifiche per sole normalizzazioni. Un ingrediente modificato può normalizzare la propria dichiarazione assente senza toccare altri ingredienti. extra assente è null; expected/value riguardano dati commerciali senza order e non sovrascrivono order. Le posizioni assenti sono null nel comando, mai undefined sul wire. L'ordine batch è indipendente dai dati commerciali.

Tutti i campi attesi devono coincidere semanticamente. Esempio: nome Farina → Farina 00 con scorta consumata 20 → 19 riesce e conserva 19. Scorta attesa 20, corrente 19, proposta 25 fallisce con revision_conflict e non scrive. Array mantengono l'ordine. Un batch con un solo conflitto non modifica nessuna voce. Ingredienti duplicati nel batch, campi sconosciuti, aggiornamenti senza campi o valori fuori contratto sono invalid_input, senza coercizione di stringhe/numeri/booleani.

Creazione con ID già presente restituisce revision_conflict senza sovrascrivere. Creazioni senza nome o con ingredienti invalidi sono invalid_input. La rimozione resta IngredientRemovalApi; non è accettata da questo comando. Un risultato sotto riserva è inventory_changed e non scrive. Permessi: unauthorized/forbidden; riferimento inesistente: not_found. Gli extra restano soggetti alle validazioni commerciali attuali.

Profilo non accetta ingredients/products/menu: eventuali chiavi aggiuntive sono rifiutate. Conserva revisione globale, token indirizzo, calendario e verifiche media attuali. Il vecchio saveStore conserva la verifica globale (nessun writer obsoleto diventa sicuro solo perché è vecchio); il nuovo admin usa il Profilo dedicato. Creazione sede e fixture/import espliciti mantengono saveStore. Nessun fallback silenzioso ai vecchi salvataggi da Magazzino o Profilo.

Errori conservano la bozza, senza retry automatico con valori expected nuovi. L'esito incerto conserva la bozza per riconciliazione esplicita, completata dal lifecycle della fase 03.
