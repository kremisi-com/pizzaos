# Contratto pubblico invariato

```ts
interface MenuOperations {
  previewPublication(actor: IndividualActor | null, storeId: string, revision: number, draftId: string): Promise<{
    promotions: { id: string; title: string }[];
    promotionRevision: string;
  }>;
}
```

È una lettura autorevole dell'impatto, senza effetti persistenti. La bozza viene valutata con gli extra correnti entro la lettura della sede. L'errore di firma extra superata non precede la revisione visiva per una bozza altrimenti valida; errori di accesso, revisione, bozza assente e catalogo invalido restano quelli esistenti. La pubblicazione reale resta una scrittura distinta con precondizioni verificate nella propria transazione. `MenuAdminApi.previewPublication` e la route HTTP mantengono firme e payload correnti.
