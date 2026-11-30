import type { IndividualLine, IndividualProduct, IndividualStore } from "@pizzaos/domain";

/** Existing menu editor boundary. onSave emits only a confirmed complete Menu line; inputs remain immutable. */
export interface MenuChoiceJourney {
  store: IndividualStore;
  product: IndividualProduct;
  line?: IndividualLine;
  quantity?: number;
  disabled?: boolean;
  avoid: string[];
  onSave: (line: IndividualLine) => void;
}
