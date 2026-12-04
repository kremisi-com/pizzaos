# Contratto UI

Contratti trasporto e dati definiti in [automation/CONTRACT_DESIGN](../automation/CONTRACT_DESIGN.md), esportati da @pizzaos/domain. Editor pubblico della feature admin:

```tsx
function CustomerMarketingAutomationEditor(props: {
 api: Pick<CustomerMarketingApi, 'automation' | 'saveAutomation'>;
 storeId: string; initial: CustomerMarketingAutomationConfiguration;
 coupons: PromotionCoupon[]; products: IndividualProduct[];
 onSaved(value: CustomerMarketingAutomationConfiguration): void;
}): React.ReactElement;
```

Riceve soltanto API pubbliche e risorsa della sede. onSaved soltanto con risposta confermata. Omissione conserva; expected originali nei retry, nessuna sostituzione implicita in conflitto. Editor distinto per sede. Errori: configurazione incompleta conserva bozza, autorizzazione fallita non salva, esito incerto rilegge prima del retry. Se modello nascosto resta selezionabile; coupon personali assegnati esclusi dai modelli.
