import type { SiteContent, SiteSection } from "@pizzaos/domain";
import styles from "./site.module.css";

export type EditorProps = {
  draft: SiteContent;
  edit(patch: Partial<SiteContent>): void;
  upload(file: File, complete: (url: string) => void): void;
};
export function update<T>(items: T[], index: number, patch: Partial<NoInfer<T>>) {
  return items.map((item, i) => i === index ? { ...item, ...patch } : item);
}

export function Text({ label, value, set, long = false }: { label: string; value: string; set(value: string): void; long?: boolean }) {
  return <label>{label}{long
    ? <textarea rows={3} value={value} onChange={event => set(event.target.value)} />
    : <input value={value} onChange={event => set(event.target.value)} />}</label>;
}

export function Toggle({ label, value, set }: { label: string; value: boolean; set(value: boolean): void }) {
  return <label className={styles.toggle}><input type="checkbox" checked={value} onChange={event => set(event.target.checked)} />{label}</label>;
}

export function Arrange<T>({ items, index, set, remove }: {items: T[]; index: number; set(items: T[]): void; remove?: boolean}) {
  function move(to: number) {
    const next = [...items];
    const [item] = next.splice(index, 1);
    if (item !== undefined) next.splice(to, 0, item);
    set(next);
  }
  return <div className={styles.row}>
    <button disabled={!index} onClick={() => move(index - 1)}>↑ Sposta su</button>
    <button disabled={index === items.length - 1} onClick={() => move(index + 1)}>↓ Sposta giù</button>
    {remove && <button onClick={() => set(items.filter((_, i) => i !== index))}>Rimuovi</button>}
  </div>;
}

export function ImageField({ value, set, upload }: { value: string; set(value: string): void; upload: EditorProps["upload"] }) {
  return <div className={styles.grid}>
    <Text label="URL immagine" value={value} set={set} />
    <label>Carica immagine · PNG, JPEG o WebP fino a 1 MB
      <input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) upload(file, set);
      }} />
    </label>
  </div>;
}

type Creative = Omit<SiteSection, "visible" | "id">;
export const hasLegacyGraphics = (id: SiteSection["id"]) => ["hero", "before", "operations", "analytics", "catalog"].includes(id);
export function CreativeFields({ value, set, upload, original }: {
  value: Creative; set(patch: Partial<Creative>): void; upload: EditorProps["upload"]; original: boolean;
}) {
  return <>
    <Text label="Titolo" value={value.title} set={title => set({ title })} />
    <Text label="Sottotitolo" value={value.subtitle} set={subtitle => set({ subtitle })} long />
    <div className={styles.grid}>
      <Text label="Testo pulsante" value={value.cta} set={cta => set({ cta })} />
      <Text label="Link pulsante" value={value.href} set={href => set({ href })} />
    </div>
    <ImageField value={value.image} set={image => set({ image })} upload={upload} />
    {original && <Toggle label="Usa grafica precedente" value={value.original} set={original => set({ original })} />}
  </>;
}
