"use client";
import { marketingNoticeVersion, validBirthday, type CustomerEngagementApi, type OrderPushApi, type StoreMarketingPreferences } from "@pizzaos/domain";
import { useCallback, useEffect, useMemo } from "react";
import { Button } from "@pizzaos/ui";
import { PrivacyLinks } from "@/features/privacy";
import { ProfileOrderPush } from "./benefit-panels";
import { SaveStatus } from "./account-panels";
import type { FieldMutation } from "./autosave";
import { useFieldEditor } from "./use-field-editor";
import styles from "./profile.module.css";

interface Props {
  api: CustomerEngagementApi;
  createMarketingPush(customerId: string): OrderPushApi;
  customerId: string;
  storeId: string;
  storeName?: string;
  refreshVersion?: number;
  invitation?: boolean;
  onPending?: (pending: boolean) => void;
}

const fields = ["email", "push", "profiling", "birthday"] as const;
export function ProfileCommunications({ api, createMarketingPush, customerId, storeId, storeName, refreshVersion, invitation, onPending }: Props) {
  const pushApi = useMemo(() => createMarketingPush(customerId), [createMarketingPush, customerId]);
  const verify = useCallback((value: StoreMarketingPreferences) => {
    if (value.storeId !== storeId || value.customerId !== customerId || value.version !== marketingNoticeVersion) {
      throw new Error("Preferenze non disponibili. Ricarica la pagina.");
    }
    return value;
  }, [storeId, customerId]);
  const read = useCallback(() => api.preferences(storeId).then(verify), [api, storeId, verify]);
  const write = useCallback((input: FieldMutation<StoreMarketingPreferences>, baseline: StoreMarketingPreferences) =>
    api.savePreferences(storeId, { customerId, storeId, version: baseline.version, revision: baseline.revision,
      email: input.email, push: input.push, profiling: input.profiling, birthday: input.birthday, answered: input.answered }).then(verify),
  [api, customerId, storeId, verify]);
  const { editor, state } = useFieldEditor(read, write, refreshVersion);
  useEffect(() => { onPending?.(editor.hasPending()); }, [editor, state, onPending]);
  const value = state.value;
  const status = <SaveStatus state={state} retry={editor.retry} discard={editor.discardConflict} />;
  if (!value) return invitation && !state.error ? null : status;
  if (!value.eligible) return invitation ? null : <p>Puoi scegliere le offerte dopo il primo ordine completato in questa pizzeria.</p>;
  const device = editor.committed()?.push ? <ProfileOrderPush api={pushApi} storeId={storeId} marketing /> : null;
  if (invitation && editor.committed()?.answered) return state.status === "saved" ? device : null;
  const blocked = ["saving", "failed", "uncertain", "conflict"].includes(state.status);
  const valid = !value.birthday || validBirthday(value.birthday.dayMonth);
  function confirm() {
    if (!editor.committed()?.answered) {
      editor.edit("answered", true);
      editor.confirmAll(...fields, "answered");
    } else editor.save(...fields);
  }
  return <><form className={invitation ? styles.form + " " + styles.card : styles.form}
    aria-label={"Offerte e promozioni " + (storeName ?? "")}
    onSubmit={event => { event.preventDefault(); if (!blocked && valid) confirm(); }}>
    <h3>Offerte e promozioni{storeName && <> · {storeName}</>}</h3>
    <p>Ogni scelta è facoltativa e vale solo per questa pizzeria. Puoi cambiarla nel profilo, in Notifiche e comunicazioni.</p>
    {(["email", "push", "profiling"] as const).map(key => <label className={styles.check} key={key}>
      <input type="checkbox" disabled={blocked} checked={value[key]} onChange={event => editor.edit(key, event.target.checked)} />
      {key === "email" ? "Offerte via email" : key === "push" ? "Offerte via push" : "Autorizzo la pizzeria a profilare i miei acquisti per personalizzare le offerte"}
    </label>)}
    <p>Le notifiche degli ordini restano separate. Per ricevere le push serve anche il permesso del dispositivo.</p>
    <label className={styles.check}><input type="checkbox" disabled={blocked} checked={!!value.birthday}
      onChange={event => editor.edit("birthday", event.target.checked ? { consent: true, dayMonth: "" } : null)} />
      Autorizzo questa pizzeria a usare il mio compleanno per le offerte</label>
    {value.birthday && <>
      <label>Compleanno (GG/MM)<input required type="text" maxLength={5} autoComplete="off" disabled={blocked}
        value={value.birthday.dayMonth} onChange={event => editor.edit("birthday", { consent: true, dayMonth: event.target.value })} /></label>
      {!valid && <p>Inserisci giorno e mese validi, senza anno.</p>}
      <p>Il buono richiede una promozione attiva e almeno un canale autorizzato.</p>
    </>}
    <p>Il marketing di PizzaOS è separato e non è attivo.</p>
    {invitation && <PrivacyLinks storeId={storeId} />}
    <div className={styles.actions}>
      <Button type="submit" disabled={!valid || blocked || !editor.hasChanges(...fields)}>Salva preferenze</Button>
      {!editor.committed()?.answered && <Button type="button" variant="secondary" disabled={blocked} onClick={() => {
        editor.edit("email", false); editor.edit("push", false); editor.edit("profiling", false); editor.edit("birthday", null);
        confirm();
      }}>No, grazie</Button>}
    </div>
    {status}
  </form>{device}</>;
}
