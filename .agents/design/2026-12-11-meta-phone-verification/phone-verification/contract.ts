import type { PhoneVerification, PhoneVerificationStart, PlatformIntegrations, IntegrationSettingsPatch } from "@pizzaos/domain";

/** Avvia o recupera la richiesta; un nuovo invio ammesso sostituisce le prove non consumate. */
export declare function start(input: PhoneVerificationStart): Promise<PhoneVerification>;
/** Legge senza reinviare; superseded non può tornare pending/approved. */
export declare function get(id: string): Promise<PhoneVerification>;
/** Approva soltanto una prova corrente del cliente autenticato. */
export declare function check(id: string, code: string): Promise<PhoneVerification>;
/** Salva esclusivamente i campi con precondizioni ancora valide, senza segreti. */
export declare function configure(id: "meta_whatsapp" | "twilio_sms", patch: IntegrationSettingsPatch): Promise<PlatformIntegrations>;
