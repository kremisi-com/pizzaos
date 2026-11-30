# Contratti pubblici

Estensioni di `IndividualStore` da `@pizzaos/domain`:
```ts
interface StorePublicInformation {
  notice?: string;
  websiteUrl?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  allergenNotice?: string;
  services?: string;
  paymentMethods?: string;
}
// publicInformation?: StorePublicInformation;
// openingHours?: { weekday: number; windows: { startMinute: number; endMinute: number }[] }[];
```
`openingHours` è una proiezione di sola lettura del calendario; indirizzo confermato ora pubblico. `publicInformation` omesso conserva il precedente, `{}` lo svuota; la revisione configura il conflitto 409. Testo >2000 o URL >2048, URL non http(s), credenziali e proprietà sconosciute danno 400 senza modificare lo stato. Gli orari derivano dal calendario anche se il payload tenta di sostituirli.

Pagina `/ordina/informazioni?sede=roma`: carica tramite `IndividualApi.stores` e `catalog`, disponibile agli ospiti. Il servizio mantiene l'isolamento di dominio. Componenti pubblici app-local:
```ts
// apps/client/src/features/store-information/index.tsx
export function StoreInformationScreen(props: { store: IndividualStore }): React.JSX.Element;
// apps/client/src/composition/store-information-shell.tsx
export function StoreInformationShell(props: { storeId?: string }): React.JSX.Element;
```
`OrderingCover` mantiene props esistenti e deriva il link informazioni da `store.id` quando presente. La demo senza sede non espone quel link. Il form `StoreConfiguration` mantiene props e callback esistenti: `onSave` riceve i valori in `draft.publicInformation`.
