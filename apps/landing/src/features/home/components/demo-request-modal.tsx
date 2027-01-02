"use client";
import type { SiteAttribution } from "@pizzaos/domain";
import { useLeadRequest } from "../use-lead-request";

import Link from "next/link";
import {
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  DEFAULT_DEMO_SUCCESS_LINKS,
  type DemoSuccessLinks,
} from "../demo-links";
import type { DemoAccess } from "../demo-handoff";
import { trackDemoAcquisition } from "../acquisition-analytics";
import {
  createDemoRequestMessage,
  type DemoRequestIntent,
} from "../demo-request-mail";
import { POLICY_LINKS } from "../policy-links";
import styles from "./demo-request-modal.module.css";

type DemoRequestModalProps = {
  readonly standalone: true;
  readonly attribution?: never;
  readonly isOpen: true;
  readonly onClose?: never;
  readonly demoLinks: DemoSuccessLinks;
  readonly requestIntent?: never;
} | {
  readonly standalone?: false;
  readonly attribution?: SiteAttribution;
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly demoLinks?: DemoSuccessLinks;
  readonly requestIntent?: DemoRequestIntent;
};

interface FormData {
  readonly name: string;
  readonly email: string;
  readonly pizzeriaName: string;
  readonly city: string;
  readonly policyConsent: boolean;
}

interface FormErrors {
  readonly name?: string;
  readonly email?: string;
  readonly pizzeriaName?: string;
  readonly policyConsent?: string;
}

interface DemoRequestSubmitResponse {
  readonly success?: boolean;
  readonly message?: string;
  readonly error?: string;
  readonly errors?: readonly string[];
  readonly demoAccess?: DemoAccess;
}

const EMPTY_FORM: FormData = {
  name: "",
  email: "",
  pizzeriaName: "",
  city: "",
  policyConsent: false,
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateForm(data: FormData): FormErrors {
  const errors: Record<string, string> = {};

  if (!data.name.trim()) {
    errors["name"] = "Nome richiesto";
  }

  if (!data.email.trim() || !EMAIL_PATTERN.test(data.email)) {
    errors["email"] = "Email valida richiesta";
  }

  if (!data.pizzeriaName.trim()) {
    errors["pizzeriaName"] = "Nome pizzeria richiesto";
  }

  if (!data.policyConsent) {
    errors["policyConsent"] =
      "Devi accettare Privacy Policy e Cookie Policy per inviare il form";
  }

  return errors;
}

export function DemoRequestModal({
  standalone = false,
  attribution,
  demoLinks = DEFAULT_DEMO_SUCCESS_LINKS,
  isOpen,
  onClose,
  requestIntent = "demo-access",
}: DemoRequestModalProps): ReactElement | null {
  const [uncertain, setUncertain] = useState(false);
  const leadRequest = useLeadRequest(attribution);
  const [formData, setFormData] = useState<FormData>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [demoAccess, setDemoAccess] = useState<DemoAccess>();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);
  const submissionPending = useRef(false);

  /* Close on Escape */
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>): void => {
      if (!submissionPending.current && e.key === "Escape") {
        onClose?.();
      }
    },
    [onClose],
  );

  /* Focus trap: focus first input when modal opens */
  useEffect(() => {
    if (!isOpen) return;
    const timer = setTimeout(() => firstInputRef.current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [isOpen]);

  /* Reset on close */
  useEffect(() => {
    if (isOpen) return;
    const timer = setTimeout(() => {
      setFormData(EMPTY_FORM);
      setErrors({});
      setSubmitted(false);
      setDemoAccess(undefined);
      setSubmitting(false);
      setSubmitError(null);
    }, 400);
    return () => clearTimeout(timer);
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  function handleBackdropClick(e: MouseEvent<HTMLDivElement>): void {
    if (!submissionPending.current && e.target === backdropRef.current) {
      onClose?.();
    }
  }

  function handleFieldChange(
    field: Exclude<keyof FormData, "policyConsent">,
  ): (e: ChangeEvent<HTMLInputElement>) => void {
    return (e) => {
      setFormData((prev) => ({ ...prev, [field]: e.target.value }));
      setSubmitError(null);
      if (errors[field as keyof FormErrors]) {
        setErrors((prev) => ({ ...prev, [field]: undefined }));
      }
    };
  }

  function handlePolicyConsentChange(e: ChangeEvent<HTMLInputElement>): void {
    setFormData((prev) => ({ ...prev, policyConsent: e.target.checked }));
    setSubmitError(null);
    if (errors.policyConsent) {
      setErrors((prev) => ({ ...prev, policyConsent: undefined }));
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    if (submissionPending.current || submitted) return;
    const validationErrors = validateForm(formData);

    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    submissionPending.current = true;
    setSubmitting(true);
    setSubmitError(null);
    const requestMessage = createDemoRequestMessage(requestIntent);

    try {
      const response = await fetch("/api/demo-request", {
        method: "POST",
        signal: AbortSignal.timeout(9000),
        body: leadRequest({
          name: formData.name,
          email: formData.email,
          pizzeriaName: formData.pizzeriaName,
          city: formData.city,
          message: requestMessage,
          policyConsent: formData.policyConsent ? "accepted" : "",
        }),
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      });
      const result = await readSubmitResponse(response);

      if (!response.ok || !result.success || ((standalone || process.env.PIZZAOS_RELEASE_TARGET === "production") && !hasBothPasses(result.demoAccess, demoLinks))) {
        if (standalone && response.status === 409) leadRequest.reset();
        setUncertain(![400, 409, 413].includes(response.status));
        setSubmitError(getSubmitErrorMessage(result));
        return;
      }

      setDemoAccess(result.demoAccess);
      setSubmitted(true);
      if (!standalone) trackDemoAcquisition("generate_lead", requestIntent);
    } catch {
      setUncertain(true);
      setSubmitError("Impossibile inviare il form. Riprova tra poco.");
    } finally {
      submissionPending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div
      ref={backdropRef}
      className={standalone ? styles.standalone : styles.backdrop}
      role={standalone ? "region" : "dialog"}
      aria-modal={standalone ? undefined : true}
      aria-labelledby="demo-modal-title"
      onClick={handleBackdropClick}
      onKeyDown={handleKeyDown}
      tabIndex={-1}
    >
      <div className={styles.modal}>
        {onClose ? <button
          type="button"
          disabled={submitting}
          onClick={onClose}
          className={styles.closeBtn}
          aria-label="Chiudi"
          id="demo-modal-close"
        >
          ×
        </button> : null}

        {submitted ? (
          /* Success state */
          <div className={styles.success} role="status" aria-live="polite">
            <div className={styles.successIcon} aria-hidden="true">
              ✓
            </div>
            <h2 className={styles.successTitle} id="demo-modal-title">
              Dati inviati!
            </h2>
            <p className={styles.successDescription}>
              {requestIntent === "free-trial" ? (
                <>
                  Grazie {formData.name}! Abbiamo registrato la richiesta di
                  prova gratuita. Ora puoi provare subito le due superfici demo
                  di PizzaOS.
                </>
              ) : (
                <>
                  Grazie {formData.name}! Ora puoi provare subito le due
                  superfici demo di PizzaOS.
                </>
              )}
            </p>
            <DemoSuccessActions demoLinks={demoLinks} demoAccess={demoAccess} />
          </div>
        ) : (
          /* Form */
          <>
            <div className={styles.eyebrow}>Accesso demo</div>
            <h2 className={styles.title} id="demo-modal-title">
              Scopri PizzaOS per la tua pizzeria
            </h2>
            <p className={styles.description}>
              Lasciaci i tuoi dati e accedi subito alla web-app cliente e alla
              dashboard admin.
            </p>

            <form className={styles.form} method="post" onSubmit={handleSubmit} noValidate>
              <input
                type="hidden"
                name="message"
                value={createDemoRequestMessage(requestIntent)}
                readOnly
              />

              <div className={styles.field}>
                <label className={styles.label} htmlFor="demo-name">
                  Nome e cognome
                </label>
                <input
                  ref={firstInputRef}
                  id="demo-name"
                  type="text"
                  className={styles.input}
                  placeholder="Mario Rossi"
                  value={formData.name}
                  disabled={submitting || uncertain}
                  onChange={handleFieldChange("name")}
                  autoComplete="name"
                  aria-required="true"
                  aria-describedby={errors.name ? "demo-name-error" : undefined}
                />
                {errors.name && (
                  <span
                    id="demo-name-error"
                    className={styles.error}
                    role="alert"
                  >
                    {errors.name}
                  </span>
                )}
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="demo-email">
                  Email
                </label>
                <input
                  id="demo-email"
                  type="email"
                  className={styles.input}
                  placeholder="mario@pizzeria.it"
                  value={formData.email}
                  disabled={submitting || uncertain}
                  onChange={handleFieldChange("email")}
                  autoComplete="email"
                  aria-required="true"
                  aria-describedby={
                    errors.email ? "demo-email-error" : undefined
                  }
                />
                {errors.email && (
                  <span
                    id="demo-email-error"
                    className={styles.error}
                    role="alert"
                  >
                    {errors.email}
                  </span>
                )}
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="demo-pizzeria">
                  Nome pizzeria
                </label>
                <input
                  id="demo-pizzeria"
                  type="text"
                  className={styles.input}
                  placeholder="Pizzeria da Mario"
                  value={formData.pizzeriaName}
                  disabled={submitting || uncertain}
                  onChange={handleFieldChange("pizzeriaName")}
                  aria-required="true"
                  aria-describedby={
                    errors.pizzeriaName ? "demo-pizzeria-error" : undefined
                  }
                />
                {errors.pizzeriaName && (
                  <span
                    id="demo-pizzeria-error"
                    className={styles.error}
                    role="alert"
                  >
                    {errors.pizzeriaName}
                  </span>
                )}
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="demo-city">
                  Città
                </label>
                <input
                  id="demo-city"
                  type="text"
                  className={styles.input}
                  placeholder="Roma"
                  value={formData.city}
                  disabled={submitting || uncertain}
                  onChange={handleFieldChange("city")}
                  autoComplete="address-level2"
                />
              </div>

              <div className={styles.consentField}>
                <label className={styles.consentLabel} htmlFor="demo-policy">
                  <input
                    id="demo-policy"
                    name="policyConsent"
                    type="checkbox"
                    value="accepted"
                    checked={formData.policyConsent}
                    disabled={submitting || uncertain}
                    onChange={handlePolicyConsentChange}
                    aria-required="true"
                    aria-describedby={
                      errors.policyConsent
                        ? "demo-policy-error"
                        : "demo-policy-copy"
                    }
                  />
                  <span id="demo-policy-copy">
                    Accetto la{" "}
                    <a
                      href={POLICY_LINKS.privacy.href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {POLICY_LINKS.privacy.label}
                    </a>{" "}
                    e la{" "}
                    <a
                      href={POLICY_LINKS.cookie.href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {POLICY_LINKS.cookie.label}
                    </a>{" "}
                    di PizzaOS.
                  </span>
                </label>
                {errors.policyConsent && (
                  <span
                    id="demo-policy-error"
                    className={styles.error}
                    role="alert"
                  >
                    {errors.policyConsent}
                  </span>
                )}
              </div>

              {/* <div className={styles.trialNote} aria-label="Offerta PizzaOS">
                <span className={styles.trialBadge}>2 mesi gratis</span>
                <span>
                  I primi due mesi sono gratuiti, senza canone iniziale.
                </span>
              </div> */}

              {submitError ? (
                <p className={styles.submitError} role="alert">
                  {submitError}
                </p>
              ) : null}

              <button
                type="submit"
                className={styles.submitBtn}
                disabled={submitting}
                id="demo-modal-submit"
              >
                {submitting ? "Invio in corso…" : "Apri la Demo →"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

function hasBothPasses(access: DemoAccess | undefined, links: DemoSuccessLinks) {
  const matches = (grant: DemoAccess["client"] | undefined, href: string) =>
    grant?.pass && grant.action === new URL("/api/pilot/auth/demo/handoff", href).href;
  return matches(access?.client, links[0].href) && matches(access?.admin, links[1].href);
}

export function DemoSuccessActions({
  demoLinks,
  demoAccess,
}: {
  readonly demoLinks: DemoSuccessLinks;
  readonly demoAccess?: DemoAccess;
}): ReactElement {
  return (
    <div className={styles.successActions}>
      {demoLinks.map((link, index) => {
        const handoff = index === 0 ? demoAccess?.client : demoAccess?.admin;
        const id =
          index === 0 ? "demo-modal-client-link" : "demo-modal-admin-link";
        const className =
          index === 0 ? styles.successPrimaryLink : styles.successSecondaryLink;
        return handoff ? (
          <form
            key={id}
            method="post"
            action={handoff.action}
            target="_blank"
            rel="noopener"
          >
            <input type="hidden" name="pass" value={handoff.pass} />
            <button type="submit" id={id} className={className}>
              {link.label}
            </button>
          </form>
        ) : (
          <Link
            key={id}
            href={link.href}
            target="_blank"
            rel="noopener noreferrer"
            id={id}
            className={className}
          >
            {link.label}
          </Link>
        );
      })}
    </div>
  );
}

async function readSubmitResponse(
  response: Response,
): Promise<DemoRequestSubmitResponse> {
  try {
    const jsonValue: unknown = await response.json();

    if (jsonValue && typeof jsonValue === "object") {
      return jsonValue as DemoRequestSubmitResponse;
    }
  } catch {
    return {};
  }

  return {};
}

function getSubmitErrorMessage(result: DemoRequestSubmitResponse): string {
  if (typeof result.error === "string" && result.error.trim()) {
    return result.error;
  }

  const firstError = result.errors?.find((error) => error.trim() !== "");

  return firstError ?? "Impossibile inviare il form. Riprova tra poco.";
}
