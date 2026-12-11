/** Account contact, separate from immutable order contact snapshots. */
export interface CustomerContact {
  phone: string;
  verificationStatus?: "legacy" | "verified" | "missing";
  availableChannels?: import("./phone-verification").PhoneVerificationChannel[];
}
export interface CustomerContactApi {
  get(): Promise<CustomerContact>;
  save(contact: CustomerContact, expectedPhone?: string, verificationId?: string): Promise<CustomerContact>;
}
