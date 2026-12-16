/** Delivery channel selected explicitly by the account owner. */
export type PhoneVerificationChannel = "sms" | "whatsapp";
export type PhoneVerificationStatus = "pending" | "approved" | "uncertain" | "failed" | "expired" | "superseded";
export interface PhoneVerification {
  id: string;
  phone: string;
  expectedPhone: string;
  channel: PhoneVerificationChannel;
  status: PhoneVerificationStatus;
  expiresAt: string;
  resendAt: string;
}
export interface PhoneVerificationStart {
  /** Checkout store. Omit for global profile verification. */
  storeId?: string;
  requestId: string;
  phone: string;
  expectedPhone: string;
  channel: PhoneVerificationChannel;
}
/** Approval proves possession; the existing contact/profile confirmation commits the change. */
export interface PhoneVerificationApi {
  start(input: PhoneVerificationStart): Promise<PhoneVerification>;
  get(id: string): Promise<PhoneVerification>;
  check(id: string, code: string): Promise<PhoneVerification>;
}
