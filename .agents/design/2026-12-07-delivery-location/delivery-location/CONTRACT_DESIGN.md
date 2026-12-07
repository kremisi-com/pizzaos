# Contratto

```ts
/** Risolve un civico alla posizione indicata. Null indica che manca un civico utilizzabile. */
type LocateDeliveryAddress = (
  storeId: string,
  coordinates: Pick<IndividualDeliveryAddress, "latitude" | "longitude">,
  signal?: AbortSignal,
) => Promise<IndividualDeliveryAddress | null>;
```

`IndividualApi.locateDeliveryAddress` invia `POST /v1/pilot/stores/:id/delivery-address-location` con `{ latitude, longitude }`. La richiesta è di sola lettura, autorizzata attraverso il proxy cliente e vincolata alla sede sui domini dedicati. Esempio: `{ "latitude": 45.07, "longitude": 7.68 }` può restituire `{ "text": "Via Verdi 10, Torino", "latitude": 45.071, "longitude": 7.681 }`, con le coordinate del civico. Un risultato privo di via, civico o punto restituisce `null`. Coordinate mancanti o non valide danno `400`, sede inesistente `404` e provider indisponibile `503`. Nessuna cache HTTP della risposta.

Il campo indirizzo passa l'indirizzo completo al callback esistente solo se l’operazione appartiene ancora alla stessa composizione. Il callback aggiorna l’indirizzo nella bozza corrente. Il lookup non scrive sul servizio e può essere ripetuto dopo un errore o una risposta persa.
