"use client";
import type { CustomerBilling, CustomerAccountProfile, CustomerProfileApi } from "@pizzaos/domain";
import { useCallback } from "react";
import type { createFieldEditor, FieldEditorSnapshot, FieldMutation } from "./autosave";
import { useFieldEditor } from "./use-field-editor";
import styles from "./profile.module.css";

export type ProfileEditor = ReturnType<typeof createFieldEditor<CustomerAccountProfile>>;
export function useProfileEditor(api: CustomerProfileApi, refreshVersion: number) {
  const read = useCallback(() => api.get(), [api]);
  const write = useCallback((input: FieldMutation<CustomerAccountProfile>) => api.save({ ...input, ...(input.birthDate ? { confirmBirthDate: true } : {}) }), [api]);
  return useFieldEditor(read, write, refreshVersion);
}
export function SaveStatus<T extends object>({ state, retry, discard }: { state: FieldEditorSnapshot<T>; retry: () => Promise<void>; discard?: () => Promise<void> }) {
  return <div aria-live="polite" className={styles.saveStatus}>
    {state.status === "loading" && <p role="status">Caricamento…</p>}
    {state.status === "saving" && <p role="status">Salvataggio in corso…</p>}
    {state.status === "saved" && <p role="status">Modifiche salvate.</p>}
    {state.error && <><p role="alert">{state.error}</p><button type="button" onClick={() => void retry()}>Riprova</button>
      {state.status === "conflict" && discard && <button type="button" onClick={() => void discard()}>Usa i dati salvati</button>}</>}
  </div>;
}
export function ProfilePersonal({ editor, state }: { editor: ProfileEditor; state: FieldEditorSnapshot<CustomerAccountProfile> }) {
  const value = state.value; const birthConfirmed = Boolean(editor.committed()?.birthDate);
  if (!value) return null;
  return <div className={styles.form}>
    <label>Nome<input autoComplete="name" required maxLength={100} value={value.name}
      onChange={event => editor.edit("name", event.target.value)} onBlur={event => { if (event.currentTarget.checkValidity()) editor.save("name"); }} /></label>
    <label>Email<input type="email" autoComplete="email" value={value.email} readOnly /></label>
    <label>Telefono per l&apos;ordine<input type="tel" autoComplete="tel" required maxLength={100} value={value.phone}
      onChange={event => editor.edit("phone", event.target.value)} onBlur={event => { if (event.currentTarget.checkValidity()) editor.save("phone"); }} /></label>
    <p>Il telefono viene usato per i prossimi ordini.</p>
    <label>Data di nascita<input type="date" autoComplete="bday" max={new Date().toLocaleDateString("en-CA")} readOnly={birthConfirmed}
      value={value.birthDate ?? ""} onChange={event => editor.edit("birthDate", event.target.value || null)} /></label>
    {birthConfirmed ? <p>Per correggere la data di nascita contatta la pizzeria.</p> : <>
      <p>Facoltativa. Dopo la conferma la pizzeria potrà correggerla su richiesta.</p>
      <button type="button" disabled={!value.birthDate || state.status === "saving"} onClick={() => editor.save("birthDate")}>Conferma data di nascita</button>
    </>}
  </div>;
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
