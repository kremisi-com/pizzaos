import type {
  RestaurantBillingCard, RestaurantBillingDetails, RestaurantBillingDetailsPatch, RestaurantBillingProfile,
  RestaurantBillingVat, RestaurantBillingVatChange, RestaurantCardSetup, RestaurantCardSetupConfirmation,
  RestaurantInvoicePayment, RestaurantInvoicePaymentChoice, RestaurantStoreOverview
} from "@pizzaos/domain";

import type { CommercialActions } from "./commercial-controls";

export interface RestaurantBillingApi extends CommercialActions {
  store(storeId: string, signal?: AbortSignal): Promise<RestaurantStoreOverview>;
  renewal(storeId: string, expected: boolean, enabled: boolean, expectedPeriodEndsAt?: string): Promise<RestaurantStoreOverview>;
  billingProfile(storeId: string, signal?: AbortSignal): Promise<RestaurantBillingProfile>;
  saveBillingDetails(storeId: string, patch: RestaurantBillingDetailsPatch): Promise<RestaurantBillingDetails>;
  saveBillingVat(storeId: string, change: RestaurantBillingVatChange): Promise<RestaurantBillingVat[]>;
  startCardSetup(storeId: string, requestId: string): Promise<RestaurantCardSetup>;
  confirmCardSetup(storeId: string, confirmation: RestaurantCardSetupConfirmation): Promise<RestaurantBillingCard>;
  invoicePdf(storeId: string, invoiceId: string): string;
  prepareInvoicePayment(storeId: string, invoiceId: string, choice: RestaurantInvoicePaymentChoice): Promise<RestaurantInvoicePayment>;
  reconcileInvoicePayment(storeId: string, invoiceId: string): Promise<RestaurantInvoicePayment>;
}
