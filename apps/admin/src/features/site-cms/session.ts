import type { SiteConsole, SiteContent, SiteMutation, SiteSnapshot } from "@pizzaos/domain";

export interface SiteApi {
  read(): Promise<SiteConsole>;
  write(change: SiteMutation): Promise<SiteConsole>;
  version(revision: number): Promise<SiteSnapshot>;
  upload(dataUrl: string): Promise<{url: string}>;
}

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key =>
    Object.hasOwn(b, key) && same(Reflect.get(a, key), Reflect.get(b, key)));
}

export function confirmed(change: SiteMutation, view: SiteConsole, target?: SiteContent): boolean {
  switch (change.action) {
    case "lead": return view.leads.some(item => item.id === change.id && item.revision !== change.revision &&
      item.status === change.status && item.notes === change.notes);
    case "publish": return view.published.revision !== change.publishedRevision && same(view.published.content, target);
    case "restore": return view.draft.revision !== change.draftRevision && same(view.draft.content, target);
    case "save": {
      const expected = change.expected.content;
      return view.draft.revision !== change.expected.revision && (Object.keys(expected) as (keyof SiteContent)[]).every(key =>
        key === "pages" ? expected.pages.every(base => {
          const local = change.content.pages.find(page => page.id === base.id);
          const current = view.draft.content.pages.find(page => page.id === base.id);
          return local && current && (Object.keys(base) as (keyof typeof base)[]).every(field =>
            same(base[field], local[field]) || same(current[field], local[field]));
        }) : same(expected[key], change.content[key]) || same(view.draft.content[key], change.content[key]));
    }
  }
}

export function fileData(file: File) {
  return new Promise<string>((resolve, reject) => {
    if (file.size > 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      reject(new Error("Usa un file PNG, JPEG o WebP fino a 1 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Impossibile leggere l’immagine."));
    reader.readAsDataURL(file);
  });
}
