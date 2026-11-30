# Contratti pubblici

Stub dei contratti previsti, disponibili dall'entry pubblico @pizzaos/domain:

File dichiarativo: [contracts.ts.stub](contracts.ts.stub). L'adapter admin ottimizza ogni File prima dell'invio; il port del form riceve comunque il File originale. Il wiring server `OrderingServiceOptions.storeImages?: MenuImages` e `OrderingHttpOptions.menuImages?: MenuImages` deve ricevere lo stesso archivio per upload e validazione dei riferimenti. Associazione di foto prodotto non compatibile con il formato/dimensioni del logo → 400, configurazione invariata.

```ts
interface IndividualStore {
  // Campi esistenti invariati. Assente in aggiornamento conserva; null rimuove.
  logoImageId?: string | null;
}
interface StoreLogoApi {
  // Upload privato; non attiva il logo. Rigetta file non validi/permessi mancanti.
  uploadLogo(storeId: string, image: File): Promise<{ id: string }>;
}
// Restituisce un percorso proxy same-origin per la sede e immagine indicate.
declare function storeLogoImagePath(storeId: string, imageId: string): string;
```

- POST `/v1/pilot/stores/:id/logo-images`: corpo binario con MIME immagine; risposta `{id:string}`. 400 invalid_input per immagine non valida, 413 oltre limite; 401 senza accesso, 403 ruolo/sede errati.
- GET `/v1/pilot/stores/:id/logo-images/:imageId`: immagine ottimizzata `image/webp`, `X-Content-Type-Options: nosniff`. Ospiti/clienti solo logo attivo; operatori della sede possono vedere anteprime. Altro ID/sede non rende pubbliche immagini private.
- PUT configurazione sede mantiene revisione richiesta e aggiunge logoImageId; 400 per riferimento inesistente/altra sede, 409 per revisione in conflitto. Nessun aggiornamento parziale in errore.
- GET `/v1/pilot/ordering-site` aggiunge `logoImageId?:string|null` a storeId/name per il dominio risolto. I domini delle sedi ammettono solo lettura delle proprie immagini; mai upload.
- `StoreConfiguration` aggiunge prop opzionale `onUploadLogo?: StoreLogoApi['uploadLogo']`; se presente mostra il controllo per sede esistente, con onSave esistente. Upload riuscito accoda immediatamente il logo alla configurazione corrente.
- `OrderingCover` aggiunge `store?: Pick<IndividualStore,'id'|'name'|'logoImageId'>`.
- `SignInScreen` aggiunge `store?: Pick<IndividualStore,'id'|'name'|'logoImageId'>`; demoOnly ignora questa prop.
- `StoreLogo` è componente client locale esportato da `apps/client/src/features/identity/index.ts`, props `{store?: Pick<IndividualStore,'id'|'name'|'logoImageId'>; width:number; height:number; className?:string}`. Usa asset PizzaOS se logo assente/in errore.
- `PoweredBy` è componente locale `apps/client/src/composition/powered-by.tsx`, montato una volta nel layout root.

Esempio: upload su roma → `{id:'a'}`; PUT roma con logoImageId:'a' e revisione corrente → logo pubblico; PUT con null → ritorno PizzaOS. Upload su milano non è associabile a roma.
