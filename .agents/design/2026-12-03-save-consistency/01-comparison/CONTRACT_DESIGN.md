# Contratti pubblici invariati

```ts
interface StoreSavePort {
  /** Salva la bozza rispetto alla baseline; false conserva la bozza senza successo. */
  onSave(draft: IndividualStore, original: IndividualStore,
    addressConfirmation?: string): Promise<IndividualStore | boolean | void>;
}
```

I tipi sono quelli pubblici esistenti. Precondizioni, permessi, revisione ed errori HTTP restano invariati. Oggetti con le stesse chiavi e valori sono equivalenti indipendentemente dall'ordine delle chiavi; gli array mantengono l'ordine. Nessun nuovo export obbligatorio per il confronto privato. Gli esempi R1–R5 devono essere verificati dal comportamento del form e delle richieste, non testando un algoritmo privato.
