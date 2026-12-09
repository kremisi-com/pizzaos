import type { IndividualIngredient, MenuDraft } from "@pizzaos/domain";

export interface MenuImportInput {
  storeId: string;
  requestId: string;
  configurationRevision: string;
  revision: number;
  ingredients: IndividualIngredient[];
  draft: MenuDraft;
}
export interface MenuImportReceipt {
  draftId: string;
  revision: number;
  configurationRevision: string;
}
export interface MenuImportPreview {
  fingerprint: string;
  ingredients: IndividualIngredient[];
  draft: MenuDraft;
}
