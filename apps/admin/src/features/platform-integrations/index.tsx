"use client";

import { useEffect, useRef, useState } from "react";
import type { IntegrationSettings, IntegrationSettingsPatch, PlatformIntegration, PlatformIntegrations, PlatformIntegrationsApi } from "@pizzaos/domain";
import { Button } from "@pizzaos/ui";
import { useUnsavedChanges } from "../unsaved-changes";
import styles from "./integrations.module.css";

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const keys = ["mode", "testRecipients", "monthlyBudgetCents", "messageCostCents", "maxDailyAttempts"] as const;
function changed(baseline: IntegrationSettings, draft: IntegrationSettings): IntegrationSettingsPatch {
  const patch: IntegrationSettingsPatch = {};
  for (const key of keys) if (!same(baseline[key], draft[key])) Object.assign(patch, { [key]: { expected: baseline[key], value: draft[key] } });
  return patch;
}
function matches(settings: IntegrationSettings, patch: IntegrationSettingsPatch, part: "expected" | "value") {
  return keys.every(key => patch[key] === undefined || same(settings[key], patch[key]?.[part]));
}
function message(failure: unknown) { return failure instanceof Error ? failure.message : "Operazione non confermata. Riprova."; }

function IntegrationEditor({ integration, environment, api, onRead }: {
  integration: PlatformIntegration; environment: PlatformIntegrations["environment"]; api: PlatformIntegrationsApi; onRead(view: PlatformIntegrations): void;
}) {
  const baseline = useRef(integration.settings);
  const [draft, setDraft] = useState(integration.settings);
  const [recipientsText, setRecipientsText] = useState(integration.settings.testRecipients.join("\n"));
  const draftRef = useRef(draft);
  const pending = useRef<IntegrationSettingsPatch | null>(null);
  const generation = useRef(0);
  const writing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [needsRecovery, setNeedsRecovery] = useState(false);
  const [conflict, setConflict] = useState(false);

  useEffect(() => {
    const token = ++generation.current;
    return () => { generation.current = token + 1; };
  }, [api]);
  useEffect(() => {
    if (!pending.current && !writing.current && same(draftRef.current, baseline.current)) {
      baseline.current = integration.settings;
      draftRef.current = integration.settings;
      setDraft(integration.settings);
      setRecipientsText(integration.settings.testRecipients.join("\n"));
    }
  }, [integration]);
  function edit<K extends keyof IntegrationSettings>(key: K, value: IntegrationSettings[K]) {
    const next = { ...draftRef.current, [key]: value };
    draftRef.current = next; setDraft(next); setFeedback("");
  }
  function accept(settings: IntegrationSettings) {
    baseline.current = settings; draftRef.current = settings; setDraft(settings);
    setRecipientsText(settings.testRecipients.join("\n"));
    pending.current = null;
    setNeedsRecovery(false); setConflict(false); setError(""); setFeedback("Configurazione salvata.");
  }
  async function save(recover: boolean) {
    if (writing.current) return;
    const patch = pending.current ?? changed(baseline.current, draftRef.current);
    if (!Object.keys(patch).length) return;
    writing.current = true; setBusy(true); setError(""); setFeedback("");
    pending.current = patch;
    const token = generation.current;
    try {
      if (recover) {
        const view = await api.get();
        if (token !== generation.current) return;
        onRead(view);
        const remote = view.integrations.find(item => item.id === integration.id)?.settings;
        if (!remote) throw new Error("Integrazione non disponibile.");
        if (matches(remote, patch, "value")) { accept(remote); return; }
        if (!matches(remote, patch, "expected")) {
          setConflict(true);
          throw new Error("La configurazione è cambiata altrove. La tua bozza è conservata; puoi usare la configurazione salvata.");
        }
      }
      const saved = await api.save(integration.id, patch);
      if (token !== generation.current) return;
      const remote = saved.integrations.find(item => item.id === integration.id)?.settings;
      if (!remote || !matches(remote, patch, "value")) throw new Error("La modifica non è ancora confermata. Riprova per verificarla.");
      onRead(saved); accept(remote);
    } catch (failure) {
      if (token === generation.current) {
        setError(message(failure));
        const invalid = failure !== null && typeof failure === "object" && "code" in failure && failure.code === "invalid_input";
        if (invalid) pending.current = null;
        setNeedsRecovery(!invalid);
      }
    } finally {
      writing.current = false;
      if (token === generation.current) setBusy(false);
    }
  }
  async function loadSaved() {
    if (writing.current) return;
    writing.current = true; setBusy(true);
    const token = generation.current;
    try {
      const view = await api.get();
      if (token !== generation.current) return;
      const remote = view.integrations.find(item => item.id === integration.id)?.settings;
      if (!remote) throw new Error("Integrazione non disponibile.");
      onRead(view); accept(remote); setFeedback("Configurazione salvata caricata.");
    } catch (failure) { if (token === generation.current) setError(message(failure)); }
    finally { writing.current = false; if (token === generation.current) setBusy(false); }
  }
  const dirty = Object.keys(changed(baseline.current, draft)).length > 0;
  useUnsavedChanges(dirty || busy || needsRecovery);
  const phone = Boolean(integration.phoneProvider);
  const credentials = integration.credentialRequirements;
  const missing = phone ? [
    ...(draft.mode !== "disabled" ? credentials?.[draft.mode] ?? [] : []),
    ...(draft.mode === "testing" && !draft.testRecipients.length ? ["Destinatari autorizzati al collaudo"] : []),
    ...(!draft.monthlyBudgetCents ? ["Budget mensile stimato"] : []),
    ...(!draft.messageCostCents ? ["Costo prudenziale per invio"] : []),
    ...(!draft.maxDailyAttempts ? ["Limite giornaliero per account, numero e IP"] : [])
  ] : integration.requirements;
  return <section className={styles.card} aria-label={integration.label}>
    <h2>{integration.label}</h2>
    {credentials && <p>Credenziali Sandbox · {credentials.testing.length ? "Configurazione da completare" : "Configurazione disponibile"}
      {environment === "production" && <> · Credenziali Produzione · {credentials.live.length ? "Configurazione da completare" : "Configurazione disponibile"}</>}</p>}
    {!phone && <p>{integration.ready ? "Configurazione disponibile; la consegna reale richiede un collaudo." : "Configurazione da completare."}</p>}
    {missing.length > 0 && (!phone || draft.mode !== "disabled") && <ul className={styles.requirements}>{missing.map(item => <li key={item}>{item}</li>)}</ul>}
    <form onSubmit={event => { event.preventDefault(); void save(false); }}>
      <fieldset disabled={busy || needsRecovery}>
        <label>Modalità<select value={draft.mode} onChange={event => edit("mode", event.target.value as IntegrationSettings["mode"])}>
          <option value="disabled">Disattivato</option>
          <option value="testing" disabled={!phone && environment !== "test"}>{phone ? "Sandbox" : "Collaudo"}</option>
          <option value="live" disabled={environment !== "production"}>{phone ? "Produzione" : "Operativo"}</option>
        </select></label>
        {integration.id !== "stripe" && <label>Destinatari autorizzati al collaudo<textarea value={recipientsText}
          onChange={event => { setRecipientsText(event.target.value); edit("testRecipients", event.target.value.split(/[\n,]/).map(value => value.trim()).filter(Boolean)); }} /></label>}
        {(phone || ["phone", "meta_whatsapp", "twilio_sms"].includes(integration.id)) && <>
          <p className={styles.hint}>Numeri internazionali con prefisso +, senza spazi. Il budget usa una stima prudenziale per invio, comprensiva della verifica; non rappresenta una fattura del provider. I tentativi giornalieri conteggiano entrambi i canali.</p>
          <label>Budget mensile stimato (centesimi USD)<input type="number" min="0" step="1" value={draft.monthlyBudgetCents} onChange={event => edit("monthlyBudgetCents", Number(event.target.value))} /></label>
          <label>Costo prudenziale per invio (centesimi USD)<input type="number" min="0" step="1" value={draft.messageCostCents} onChange={event => edit("messageCostCents", Number(event.target.value))} /></label>
          <label>Limite giornaliero per account, numero e IP<input type="number" min="0" step="1" value={draft.maxDailyAttempts} onChange={event => edit("maxDailyAttempts", Number(event.target.value))} /></label>
        </>}
      </fieldset>
      <div className={styles.actions}>
        {!needsRecovery && <Button type="submit" disabled={busy || !dirty}>Salva</Button>}
        {needsRecovery && !conflict && <Button type="button" disabled={busy} onClick={() => void save(true)}>Riprova</Button>}
        {needsRecovery && <Button variant="secondary" type="button" disabled={busy} onClick={() => void loadSaved()}>Usa configurazione salvata</Button>}
      </div>
    </form>
    {busy && <p role="status">Verifica della configurazione…</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {feedback && <p role="status">{feedback}</p>}
  </section>;
}

export function PlatformIntegrationsScreen({ api }: { api: PlatformIntegrationsApi }) {
  const [view, setView] = useState<PlatformIntegrations | null>(null);
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);
  const [storeId, setStoreId] = useState("");
  const [preparation, setPreparation] = useState(false);
  const generation = useRef(0);
  const readVersion = useRef(0);
  useEffect(() => {
    const token = ++generation.current;
    setStoreId(""); setView(null); setPreparation(false); setChecking(false); setError("");
    void api.get().then(result => { if (token === generation.current) { setView(result); setError(""); } })
      .catch(failure => { if (token === generation.current) setError(message(failure)); });
    return () => { generation.current = token + 1; };
  }, [api]);
  async function read(prepare: boolean) {
    if (checking) return;
    const token = generation.current;
    const version = readVersion.current;
    setChecking(true); setError("");
    try {
      const result = await api.get();
      if (token === generation.current && version === readVersion.current) { setView(result); setPreparation(prepare); }
    } catch (failure) { if (token === generation.current) setError(message(failure)); }
    finally { if (token === generation.current) setChecking(false); }
  }
  function acceptRead(id: string, result: PlatformIntegrations) {
    readVersion.current++;
    // A row's response must not roll back a newer result from another row.
    setView(current => current ? { ...current, integrations: current.integrations.map(item =>
      item.id === id ? result.integrations.find(updated => updated.id === id) ?? item : item) } : result);
  }
  const stores = new Map(view?.integrations.flatMap(item => item.store ? [[item.store.id, item.store.name] as const] : []));
  return <div className={styles.screen}>
    <div className={styles.toolbar}>
      <p>Ambiente: <strong>{view?.environment ?? "Caricamento…"}</strong></p>
      <Button variant="secondary" type="button" disabled={checking || !view} onClick={() => void read(true)}>Passaggio a operativo</Button>
    </div>
    <p className={styles.hint}>Test e produzione hanno dati e credenziali separati. Le email di accesso restano indipendenti dalla sospensione delle comunicazioni.</p>
    {stores.size > 0 && <div className={styles.card}>
      <label>Pizzeria<select value={storeId} onChange={event => setStoreId(event.target.value)}>
        <option value="">Configurazione globale</option>
        {[...stores].map(([id, name]) => <option key={id} value={id}>{name} · {id}</option>)}
      </select></label>
      <p>{storeId ? "Il checkout usa le impostazioni di questa sede." : "La verifica del telefono dal profilo usa la configurazione globale."} In Sandbox gli invii ai numeri autorizzati possono avere un costo.</p>
    </div>}
    {error && <div role="alert"><p className={styles.error}>{error}</p><Button type="button" disabled={checking} onClick={() => void read(false)}>Riprova</Button></div>}
    {preparation && view && <section className={styles.card} aria-label="Passaggio a operativo">
      <h2>Passaggio a operativo</h2>
      <p>{view.environment === "test" ? "Questo è l’ambiente di test. Prepara e verifica separatamente l’ambiente di produzione." : "Controlla ogni integrazione e conferma separatamente le attivazioni desiderate."}</p>
      <ul>{view.integrations.map(item => <li key={item.id}>{item.store && item.store.name + " · "}{item.label}: {item.requirements.length ? "requisiti mancanti" : item.settings.mode === "disabled" ? "disattivato" : "configurazione disponibile"}</li>)}</ul>
      <p>Nessuna modalità è stata modificata. La configurazione disponibile non attesta un collaudo reale.</p>
    </section>}
    {view && <div className={styles.grid}>{view.integrations.map(item => <div key={item.id} hidden={(item.store?.id ?? "") !== storeId}><IntegrationEditor integration={item} environment={view.environment} api={api} onRead={result => acceptRead(item.id, result)} /></div>)}</div>}
  </div>;
}
