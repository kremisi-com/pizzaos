# Contratti pubblici
```ts
export interface StoreClientPalette { primary: string; secondary: string }
// IndividualStore.clientPalette?: StoreClientPalette | null
// PUT /v1/pilot/stores/:id: omitted preserves, null resets, complete valid object saves.
// GET catalog and GET ordering-site include clientPalette when configured/null.
// @pizzaos/brand
export function getClientThemeStyleVariables(palette?: StoreClientPalette | null): SurfaceThemeStyleVariables;
```
La funzione restituisce un tema client completo. Token primario: --pizzaos-color-primary (colore scelto), -primary-foreground (bianco/nero contrastante), -primary-hover, -primary-soft, -primary-rgb; --pizzaos-color-primary-text per testo/link su bianco. Secondario: --pizzaos-color-secondary, -secondary-foreground, -secondary-hover, -secondary-soft, -secondary-rgb, -secondary-text. Focus contrastante. Token semantici di errore/successo/avviso invariati. Input null/assente produce lo stesso default. Nessuna mutazione di temi globali.

Editor: campi accessibili «Colore primario», «Colore secondario» per codice, picker con nomi distinti e comando «Ripristina colori PizzaOS». Anteprima del primario e del Carrello. I codici invalidi non devono produrre un salvataggio.
