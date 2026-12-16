/** Live requires production. Phone sandbox also works with isolated credentials in production. */
export type IntegrationMode = "disabled" | "testing" | "live";
export type PlatformIntegrationId = string;
export interface IntegrationSettings {
  mode: IntegrationMode;
  testRecipients: string[];
  monthlyBudgetCents: number;
  messageCostCents: number;
  maxDailyAttempts: number;
}
export type IntegrationSettingsPatch = {
  [K in keyof IntegrationSettings]?: { expected: IntegrationSettings[K]; value: IntegrationSettings[K] };
};
export interface PlatformIntegration {
  id: PlatformIntegrationId;
  label: string;
  /** IDs are opaque. Missing store means platform-wide policy for profile verification. */
  store?: { id: string; name: string };
  phoneProvider?: "meta_whatsapp" | "twilio_sms";
  credentialRequirements?: { testing: string[]; live: string[] };
  settings: IntegrationSettings;
  /** Missing configuration names only; never values or credentials. */
  requirements: string[];
  ready: boolean;
}
export interface PlatformIntegrations {
  environment: "test" | "production";
  integrations: PlatformIntegration[];
}
export interface PlatformIntegrationsApi {
  get(): Promise<PlatformIntegrations>;
  save(id: PlatformIntegrationId, patch: IntegrationSettingsPatch): Promise<PlatformIntegrations>;
}
