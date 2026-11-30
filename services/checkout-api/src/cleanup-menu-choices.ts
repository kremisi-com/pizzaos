import { document } from "./realtime/projection";

export interface LegacyMenuChange { storeId: string; productId: string; draftId: string | null; groupIds: string[]; optionIds: string[]; }
function label(value: unknown): string { return typeof value === "string" ? value.trim().toLocaleLowerCase("it-IT").replaceAll("’", "'").replace(/\s+/g," ") : ""; }
function items(value: unknown): unknown[] { return Array.isArray(value) ? value : []; }
/** Selective development-data migration. Purchased order snapshots are never traversed or repriced. */
export function cleanupMenuSnapshot(source: Readonly<Record<string, unknown>>): { snapshot: Record<string, unknown>; changes: LegacyMenuChange[] } {
  const snapshot: Record<string, unknown> = { ...structuredClone(source) };
  const changes: LegacyMenuChange[] = [];
  function product(value: unknown, storeId: string, draftId: string | null): unknown {
    const current = document(value);
    const groups = items(current.groups).map(document);
    const removed = groups.filter(group => ["scegli l'impasto","scegli la pizza"].includes(label(group.name)));
    if (!removed.length) return value;
    const keep = groups.filter(group => !removed.includes(group));
    const stillUsed = new Set(keep.flatMap(group => items(group.optionIds)));
    const obsoleteOptions = new Set(removed.flatMap(group => items(group.optionIds)).filter(id => !stillUsed.has(id)));
    const options = items(current.options);
    const removedOptions = options.map(document).filter(option => obsoleteOptions.has(option.id));
    changes.push({storeId, productId:String(current.id), draftId,
      groupIds:removed.map(group => String(group.id)), optionIds:removedOptions.map(option => String(option.id))});
    return {...current,groups:keep,options:options.filter(option => !obsoleteOptions.has(document(option).id))};
  }
  snapshot.stores = Object.fromEntries(Object.entries(document(snapshot.stores)).map(([storeId,value]) => {
    const store = document(value);
    return [storeId,{...store,products:items(store.products).map(item => product(item,storeId,null))}];
  }));
  snapshot.menuDrafts = Object.fromEntries(Object.entries(document(snapshot.menuDrafts)).map(([storeId,value]) => {
    const workspace = document(value);
    const previousCount = changes.length;
    const drafts = items(workspace.drafts).map(value => { const draft = document(value); return {...draft,products:items(draft.products).map(item => product(item,storeId,String(draft.id)))}; });
    return [storeId,{...workspace,...(changes.length > previousCount ? {revision:(typeof workspace.revision === "number" ? workspace.revision : 0)+1} : {}),drafts}];
  }));
  return {snapshot,changes};
}
