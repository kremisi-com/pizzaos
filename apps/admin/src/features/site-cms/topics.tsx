import { useState } from "react";
import type { TopicPage } from "@pizzaos/domain";
import { Arrange, ImageField, Text, Toggle, update, type EditorProps } from "./fields";
import styles from "./site.module.css";

export function Topics({ draft: { pages }, edit, upload }: EditorProps) {
  const [index, select] = useState(0);
  const page = pages[index];
  function change(patch: Partial<TopicPage>) {
    edit({ pages: update(pages, index, patch) });
  }
  return <div className={styles.stack}>
    <label>Pagina
      <select value={index} onChange={event => select(Number(event.target.value))}>
        {pages.map((item, i) => <option value={i} key={item.id}>{item.title || item.slug}</option>)}
      </select>
    </label>
    <div key={page.id} className={styles.stack}>
      <Toggle label="Visibile" value={page.visible} set={visible => change({ visible })} />
      <Text label="Indirizzo della pagina" value={page.slug} set={slug => change({ slug })} />
      <Text label="Titolo SEO" value={page.seoTitle} set={seoTitle => change({ seoTitle })} />
      <Text label="Descrizione SEO" long value={page.description} set={description => change({ description })} />
      <Text label="Titolo principale" value={page.title} set={title => change({ title })} />
      <Text label="Introduzione" long value={page.intro} set={intro => change({ intro })} />
      <h2>Sezioni</h2>
      {page.sections.map((item, i) => {
        function patch(fields: Partial<typeof item>) {
          change({ sections: update(page.sections, i, fields) });
        }
        return <details key={i}>
          <summary>{item.title || "Titolo"}</summary>
          <div className={styles.stack}>
            <Text label="Titolo" value={item.title} set={title => patch({ title })} />
            <Text label="Testo" long value={item.text} set={text => patch({ text })} />
            <ImageField value={item.image} set={image => patch({ image })} upload={upload} />
            <Text label="Descrizione immagine" value={item.alt} set={alt => patch({ alt })} />
            <Arrange items={page.sections} index={i} set={sections => change({ sections })} remove={page.sections.length > 1} />
          </div>
        </details>;
      })}
      <button disabled={page.sections.length >= 16} onClick={() => change({
        sections: [...page.sections, { title: "", text: "", image: "", alt: "" }],
      })}>Aggiungi sezione</button>
      <h2>FAQ</h2>
      {page.faq.map((item, i) => <details key={i}>
        <summary>{item.question || "Nuova domanda"}</summary>
        <div className={styles.stack}>
          <Text label="Domanda" value={item.question} set={question => change({ faq: update(page.faq, i, { question }) })} />
          <Text label="Risposta" value={item.answer} long set={answer => change({ faq: update(page.faq, i, { answer }) })} />
          <Arrange items={page.faq} index={i} set={faq => change({ faq })} remove={page.faq.length > 1} />
        </div>
      </details>)}
      <button disabled={page.faq.length >= 20} onClick={() => change({
        faq: [...page.faq, { question: "", answer: "" }],
      })}>Aggiungi domanda</button>
      <h2>Pagine correlate</h2>
      {pages.filter(item => item.id !== page.id).map(item =>
        <Toggle key={item.id} label={item.title || item.slug} value={page.related.includes(item.id)}
          set={checked => change({ related: checked ? [...page.related, item.id] : page.related.filter(id => id !== item.id) })} />
      )}
    </div>
  </div>;
}
