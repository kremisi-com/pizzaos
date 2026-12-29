import { marketingNoticeVersion, validBirthday, type StoreMarketingChoices, type StoreMarketingCommand, type StoreMarketingPreferences } from "@pizzaos/domain";
import { OrderingError } from "../ordering-error";

type Purpose = keyof StoreMarketingChoices;
interface ConsentEvent {
  actorId: string; at: string; version: number;
  changes: Partial<Record<Purpose, boolean>>;
}
export interface PreferencesDocument {
  storeId: string; customerId: string;
  version: typeof marketingNoticeVersion; preferences: StoreMarketingChoices;
  history: ConsentEvent[];
}
export function emptyPreferences(storeId: string, customerId: string): PreferencesDocument {
  return { storeId, customerId, version: marketingNoticeVersion, history: [],
    preferences: { email: false, push: false, profiling: false, birthday: null, answered: false } };
}
export function currentDocument(row: PreferencesDocument) {
  if (row.version === marketingNoticeVersion) return row;
  const reset = emptyPreferences(row.storeId, row.customerId);
  reset.history = row.history ?? [];
  return reset;
}
export function snapshot(row: PreferencesDocument, eligible: boolean): StoreMarketingPreferences {
  const { customerId, storeId, preferences, history } = currentDocument(row);
  return { ...structuredClone(preferences), customerId, storeId, revision: history.length, eligible,
    version: marketingNoticeVersion, pizzaosMarketing: false };
}
function invalid(): never { throw new OrderingError("invalid_input", "Controlla le preferenze della pizzeria."); }
function conflict(): never { throw new OrderingError("revision_conflict", "Le preferenze sono cambiate. Verifica le scelte salvate."); }
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function birthday(value: unknown): StoreMarketingChoices["birthday"] {
  if (value === null) return null;
  if (!object(value) || Object.keys(value).length !== 2 || value.consent !== true || !validBirthday(value.dayMonth)) invalid();
  return { dayMonth: value.dayMonth, consent: true };
}
const purposes = ["email", "push", "profiling", "birthday", "answered"] as const;
export function applyChoices(row: PreferencesDocument, input: StoreMarketingCommand, actorId: string, now: Date, correction = false) {
  if (!object(input) || Object.keys(input).some(key => ![...purposes, "customerId", "storeId", "version", "revision"].includes(key))
    || !purposes.some(key => Object.hasOwn(input, key)) || !Number.isSafeInteger(input.revision) || input.revision < 0) invalid();
  if (input.customerId !== row.customerId || input.storeId !== row.storeId) throw new OrderingError("forbidden", "Account o pizzeria non corrispondenti.");
  const document = currentDocument(row);
  if (input.version !== marketingNoticeVersion || input.revision > document.history.length) conflict();
  const next = structuredClone(document.preferences);
  const changes: ConsentEvent["changes"] = {};
  for (const key of purposes) {
    if (!Object.hasOwn(input, key)) continue;
    const field = input[key];
    if (!object(field) || Object.keys(field).length !== 2 || !Object.hasOwn(field, "expected") || !Object.hasOwn(field, "value")) invalid();
    if (key === "birthday") {
      const expected = birthday(field.expected);
      const value = birthday(field.value);
      if (correction && (!next.birthday || !value)) throw new OrderingError("forbidden", "Compleanno non autorizzato.");
      if (next.birthday?.dayMonth === value?.dayMonth) continue;
      if (next.birthday?.dayMonth !== expected?.dayMonth) conflict();
      next.birthday = value;
      changes.birthday = !!value;
    } else {
      if (typeof field.expected !== "boolean" || typeof field.value !== "boolean" || key === "answered" && !field.value) invalid();
      if (next[key] === field.value) continue;
      if (next[key] !== field.expected) conflict();
      next[key] = changes[key] = field.value;
    }
    if (document.history.slice(input.revision).some(event => Object.hasOwn(event.changes, key))) conflict();
  }
  // A stale invitation cannot contradict a decision already made on another device.
  if (input.answered && document.preferences.answered && (Object.keys(changes).length
    || purposes.some(key => key !== "answered" && !input[key] && document.preferences[key]))) conflict();
  if (!next.answered) next.answered = changes.answered = true;
  if (Object.keys(changes).length) {
    document.history.push({ actorId, at: now.toISOString(), version: marketingNoticeVersion, changes });
    Object.assign(row, document, { preferences: next });
  }
  return snapshot(row, true);
}
