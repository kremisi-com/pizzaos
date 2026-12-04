/** Account contact, separate from immutable order contact snapshots. */
export interface CustomerContact { phone: string; }
export interface CustomerContactApi {
  get(): Promise<CustomerContact>;
  save(contact: CustomerContact, expectedPhone?: string): Promise<CustomerContact>;
}
