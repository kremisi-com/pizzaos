"use client";
import { validBirthday } from "@pizzaos/domain";
import { PizzaLoading } from "@/features/loading";
import type { CustomerBilling, CustomerAccountProfile, CustomerProfileApi, PhoneVerification, PhoneVerificationApi } from "@pizzaos/domain";
import { useCallback, useRef } from "react";
import { PhoneVerificationFields, usePhoneProof } from "../identity/components/phone-verification-fields";
import type { createFieldEditor, FieldEditorSnapshot, FieldMutation } from "./autosave";
import { useFieldEditor } from "./use-field-editor";
import styles from "./profile.module.css";

export type ProfileEditor = ReturnType<typeof createFieldEditor<CustomerAccountProfile>>;
export function useProfileEditor(api: CustomerProfileApi, refreshVersion: number) {
  const proofs = useRef(new Map<string, string>());
  const read = useCallback(async () => {
    const profile = await api.get();
    return { birthdayForPizzaOS: false, birthdayStores: [], ...profile };
  }, [api]);
  const write = useCallback((input: FieldMutation<CustomerAccountProfile>) => {
    const proof = input.phone ? proofs.current.get(JSON.stringify([input.phone.value, input.phone.expected])) : undefined;
    const { birthdayForPizzaOS, birthdayStores, ...rest } = input;
    return api.save({ ...rest,
      ...(birthdayForPizzaOS ? { birthdayForPizzaOS: { expected: birthdayForPizzaOS.expected ?? false, value: birthdayForPizzaOS.value ?? false } } : {}),
      ...(birthdayStores ? { birthdayStores: { expected: birthdayStores.expected ?? [], value: birthdayStores.value ?? [] } } : {}), ...(proof ? { phoneVerificationId: proof } : {}) }).then(profile => ({ birthdayForPizzaOS: false, birthdayStores: [], ...profile }));
  }, [api]);
  const registerPhoneVerification = useCallback((phone: string, expectedPhone: string, verification: PhoneVerification) => {
    proofs.current.set(JSON.stringify([phone, expectedPhone]), verification.id);
  }, []);
  return { ...useFieldEditor(read, write, refreshVersion), registerPhoneVerification };
}
export function SaveStatus<T extends object>({ state, retry, discard }: { state: FieldEditorSnapshot<T>; retry: () => Promise<void>; discard?: () => Promise<void> }) {
  return <div aria-live="polite" className={styles.saveStatus}>
    {state.status === "loading" && <PizzaLoading compact label="Caricamento…" />}
    {state.status === "saving" && <p role="status">Salvataggio in corso…</p>}
    {state.status === "saved" && <p role="status">Modifiche salvate.</p>}
    {state.error && <><p role="alert">{state.error}</p><button type="button" onClick={() => void retry()}>Riprova</button>
      {state.status === "conflict" && discard && <button type="button" onClick={() => void discard()}>Usa i dati salvati</button>}</>}
  </div>;
}
function FieldIcon({ locked = false }: { locked?: boolean }) {
  return <svg className={styles.fieldIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={locked ? "M5 11h14v11H5zM8 11V7a4 4 0 0 1 8 0v4M12 15v3" : "m16 3 5 5-12 12-6 1 1-6L16 3ZM13 6l5 5"} />
  </svg>;
}
export function ProfilePersonal({ storeId, editor, state, verificationApi, registerPhoneVerification }: {
  storeId?: string; editor: ProfileEditor; state: FieldEditorSnapshot<CustomerAccountProfile>;
  verificationApi?: PhoneVerificationApi;
  registerPhoneVerification?: (phone: string, expectedPhone: string, verification: PhoneVerification) => void;
}) {
  const [verified, setVerified] = usePhoneProof();
  const value = state.value; const committed = editor.committed();
  if (!value) return null;
  const fields = ["name", "phone", "birthDate", "birthdayForPizzaOS", "birthdayStores"] as const;
  const changed = editor.hasChanges(...fields);
  const grants = !!value.birthdayForPizzaOS || !!value.birthdayStores?.length;
  const birthdayReady = value.birthDate
    ? validBirthday(value.birthDate) && (grants || !!committed?.birthDate && !editor.hasChanges("birthDate"))
    : !grants || !!committed?.birthDate;
  const blocked = ["failed", "uncertain", "conflict"].includes(state.status);
  const needsVerification = Boolean(verificationApi && value.phone !== committed?.phone && value.phoneVerificationChannels !== undefined);
  const phoneApproved = verified?.phone === value.phone && verified.expectedPhone === committed?.phone;
  return <form className={`${styles.form} ${styles.personalForm}`} onSubmit={event => {
    event.preventDefault();
    if (birthdayReady && !blocked && (!needsVerification || phoneApproved) && event.currentTarget.reportValidity()) {
      if (committed?.birthDate && !value.birthDate) {
        editor.edit("birthdayForPizzaOS", false);
        editor.edit("birthdayStores", []);
      }
      editor.save(...fields);
    }
  }}>
    <label><span className={styles.fieldLabel}>Nome<FieldIcon /></span><input autoComplete="name" required maxLength={100} value={value.name}
      onChange={event => editor.edit("name", event.target.value)} /></label>
    <label><span className={styles.fieldLabel}>Email<FieldIcon locked /></span><input type="email" autoComplete="email" value={value.email} readOnly /></label>
    <label><span className={styles.fieldLabel}>Telefono per l&apos;ordine<FieldIcon /></span><input type="tel" autoComplete="tel" required maxLength={100} disabled={state.status === "saving"} value={value.phone}
      onChange={event => editor.edit("phone", event.target.value)} /></label>
    <p>Il telefono viene usato per i prossimi ordini.</p>
    {needsVerification && phoneApproved && <p role="status">Telefono verificato. Conferma per salvare il numero.</p>}
    {needsVerification && !phoneApproved && verificationApi && <PhoneVerificationFields api={verificationApi} phone={value.phone} expectedPhone={committed?.phone ?? ""}
      channels={value.phoneVerificationChannels} onVerified={verification => {
        registerPhoneVerification?.(verification.phone, committed?.phone ?? "", verification);
        editor.edit("phone", verification.phone);
        setVerified(verification);
      }} />}
    <label><span className={styles.fieldLabel}>Compleanno (GG/MM)</span>
      <input type="text" maxLength={5} pattern="[0-9]{2}/[0-9]{2}" disabled={state.status === "saving"}
        value={value.birthDate ?? ""} onChange={event => {
          editor.edit("birthDate", event.target.value || null);
        }} /></label>
    <label><input type="checkbox" checked={!!value.birthdayForPizzaOS} disabled={state.status === "saving"}
      onChange={event => {
        editor.edit("birthdayForPizzaOS", event.target.checked);
      }} />Autorizzo PizzaOS a usare il mio compleanno</label>
    {storeId && <label><input type="checkbox" checked={value.birthdayStores?.includes(storeId) ?? false} disabled={state.status === "saving"}
      onChange={event => {
        const others = (value.birthdayStores ?? []).filter(id => id !== storeId);
        editor.edit("birthdayStores", event.target.checked ? [...others, storeId] : others);
      }} />Autorizzo questa pizzeria a usare il mio compleanno</label>}
    <p>Ogni compleanno ricevi un buono regalo, se la promozione compleanno è attiva in questa sede e hai acconsentito alle comunicazioni promozionali.</p>
    <button type="submit" disabled={!birthdayReady || !changed || blocked || needsVerification && !phoneApproved}>Conferma nuovi dati</button>
  </form>;
}
const emptyBilling = (): CustomerBilling => ({ kind: "private", name: "", taxCode: "", vatNumber: "", address: "", postalCode: "", city: "", province: "", recipientCode: "", pec: "" });
export function ProfileBilling({ editor, state }: { editor: ProfileEditor; state: FieldEditorSnapshot<CustomerAccountProfile> }) {
  if (!state.value) return null;
  const billing = state.value.billing ?? emptyBilling();
  function field(key: keyof Omit<CustomerBilling, "kind">, label: string, required = false, pattern?: string) {
    return <label key={key}>{label}<input required={required} pattern={pattern} maxLength={key === "province" ? 2 : key === "postalCode" ? 5 : 200}
      type={key === "pec" ? "email" : "text"} value={billing?.[key] ?? ""}
      onChange={event => { if (billing) editor.edit("billing", { ...billing, [key]: ["taxCode", "province", "recipientCode"].includes(key) ? event.target.value.toUpperCase() : event.target.value }); }} /></label>;
  }
  return <form className={styles.form} onSubmit={event => event.preventDefault()} onBlur={event => {
    if (event.currentTarget.checkValidity()) editor.save("billing");
  }}>
    <label>Tipo<select value={billing.kind} onChange={event => editor.edit("billing", { ...billing, kind: event.target.value === "company" ? "company" : "private" })}>
      <option value="private">Privato</option><option value="company">Azienda</option></select></label>
    {field("name", billing.kind === "company" ? "Ragione sociale" : "Nome e cognome", true)}
    {field("taxCode", billing.kind === "company" ? "Codice fiscale se diverso" : "Codice fiscale", billing.kind === "private", "[A-Za-z0-9]{16}|[0-9]{11}")}
    {billing.kind === "company" && field("vatNumber", "Partita IVA", true, "[0-9]{11}")}
    {field("address", "Indirizzo", true)}{field("postalCode", "CAP", true, "[0-9]{5}")}
    {field("city", "Comune", true)}{field("province", "Provincia", true, "[A-Za-z]{2}")}
    {billing.kind === "company" && <>{field("recipientCode", "Codice destinatario", false, "[A-Za-z0-9]{7}")}{field("pec", "PEC")}</>}
    <p>I dati restano nel profilo e non generano una richiesta di fattura.</p>
    <button type="button" className={styles.secondary} onClick={() => { editor.edit("billing", null); editor.save("billing"); }}>Rimuovi dati di fatturazione</button>
  </form>;
}
