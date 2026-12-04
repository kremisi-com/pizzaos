/** Per-store automation. Pending requests retain their original Google URL. */
export interface CustomerReviewRequestConfiguration {
  enabled: boolean;
  googleReviewUrl: string | null;
}
/** Omission preserves a field; null clears the URL only while disabled. */
export interface CustomerReviewRequestMutation {
  enabled?: { expected: boolean; value: boolean };
  googleReviewUrl?: { expected: string | null; value: string | null };
}
