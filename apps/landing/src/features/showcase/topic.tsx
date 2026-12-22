import type { TopicPage } from "@pizzaos/domain";
import Image from "next/image";
import { useSyncExternalStore } from "react";
import styles from "./topic.module.css";

type Props = {
  topic: TopicPage;
  pages: TopicPage[];
  query: string;
  demo(): void;
};

function Artwork({ image, alt }: TopicPage["sections"][number]) {
  if (!image) return null;
  const photo = image.endsWith(".jpg");
  return <div className={photo ? styles.photo : styles.art}>
    <Image unoptimized fill src={image} alt={alt} />
  </div>;
}

// The demo needs a live event handler, including on slow first navigations.
const subscribe = () => () => {};

export function Topic({ topic, pages, query, demo }: Props) {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  const related = topic.related.flatMap(id => pages.filter(p => p.visible && p.id === id));
  const lead = topic.sections[0];
  return <article className={styles.page}>
    <header className={styles.hero}>
      <div className={styles.wrap}>
        <div>
          <h1>{topic.title}</h1>
          <p>{topic.intro}</p>
          <button type="button" disabled={!ready} onClick={demo}>Apri la demo <span aria-hidden="true">↗</span></button>
        </div>
        {lead && <Artwork {...lead} />}
      </div>
    </header>
    <div className={styles.wrap}>
      {topic.sections.map((item, index) => <section key={index} className={styles.step}>
        <h2>{item.title}</h2>
        <div>
          <p>{item.text}</p>
          {index > 0 && <Artwork {...item} />}
        </div>
      </section>)}
      {!!topic.faq.length && <section className={styles.step}>
        <h2>Domande frequenti</h2>
        <div>
          {topic.faq.map(({ question, answer }, i) => <details key={i}>
            <summary>{question}</summary>
            <p>{answer}</p>
          </details>)}
        </div>
      </section>}
      {!!related.length && <nav aria-label="Pagine correlate" className={styles.step}>
        <h2>Pagine correlate</h2>
        <div>{related.map(item =>
          <a key={item.id} href={"/" + item.slug + query}>{item.title}<span aria-hidden="true">→</span></a>
        )}</div>
      </nav>}
    </div>
  </article>;
}
