import type { CustomerFieldChange } from "./customer-profile";

export interface CustomerTag { id: string; name: string; }
export interface CustomerClassification {
  blacklist: boolean;
  goldenlist: boolean;
  tagIds: string[];
}
export interface CustomerClassificationWorkspace {
  tags: CustomerTag[];
  customers: Record<string, CustomerClassification>;
}
export interface CustomerClassificationMutation {
  blacklist?: CustomerFieldChange<boolean>;
  goldenlist?: CustomerFieldChange<boolean>;
  tags?: Record<string, CustomerFieldChange<boolean>>;
}
export interface CustomerClassificationApi {
  classification(storeId: string): Promise<CustomerClassificationWorkspace>;
  saveClassification(storeId: string, customerId: string, input: CustomerClassificationMutation): Promise<CustomerClassification>;
  saveTag(storeId: string, tagId: string, input: CustomerFieldChange<string | null>): Promise<CustomerClassificationWorkspace>;
}
