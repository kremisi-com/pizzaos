import type { CustomerContactApi } from "@pizzaos/domain";

export const savedCustomerContact: CustomerContactApi = {
  get: async () => ({ phone: "3331234567" }),
  save: async contact => contact
};
