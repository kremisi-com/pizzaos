import { isTopicImage, type SiteContent } from "@pizzaos/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./site.module.css";

export function Preview({ origin, content, title }: { origin: string; content: SiteContent; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [mobile, resize] = useState(false);
  const [ready, setReady] = useState(false);
  const [src, setSrc] = useState("");
  const [topic, selectTopic] = useState("");
  const [variant, choose] = useState("");
  const preview = useMemo(() => {
    const [testId, variantId] = variant.split("/");
    const test = content.experiments.find(e => e.id === testId);
    const v = test?.variants.find(item => item.id === variantId);
    const sections = !test || !v ? content.sections : content.sections.map(s => s.id !== test.section ? s : {
      ...s, title: v.title || s.title, subtitle: v.subtitle || s.subtitle, original: s.original || v.original,
      cta: v.cta || s.cta, href: v.href || s.href, image: v.image || s.image
    });
    // A partially typed image URL is not ready to render in the frame.
    const pages = content.pages.map(page => ({
      ...page, sections: page.sections.map(item => isTopicImage(item.image) ? item : { ...item, image: "" })
    }));
    return { ...content, sections, pages, experiments: [] };
  }, [variant, content]);
  useEffect(() => {
    function handshake(event: MessageEvent) {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow || event.data?.type !== "pizzaos:ready") return;
      frame.current?.contentWindow?.postMessage({ type: "pizzaos:preview", content: preview, topic }, origin);
      setReady(true);
    }
    window.addEventListener("message", handshake);
    setSrc(origin + "/?preview=1");
    return () => window.removeEventListener("message", handshake);
  }, [origin, preview, topic]);
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ type: "pizzaos:preview", content: preview, topic }, origin);
  }, [ready, preview, origin, topic]);
  return <div className={styles.stack}>
    <div className={styles.row}>
      <h2>{title}</h2>
      <label>Pagina<select value={topic} onChange={event => selectTopic(event.target.value)}>
        <option value="">Contenuto base</option>
        {content.pages.map(page => <option value={page.id} key={page.id}>{page.title}</option>)}
      </select></label>
      <label>Variante<select disabled={!!topic} value={variant} onChange={event => choose(event.target.value)}>
        <option value="">Contenuto base</option>
        {content.experiments.flatMap(e => e.variants.map(v => <option key={e.id + "/" + v.id} value={e.id + "/" + v.id}>{e.name} · {v.id}</option>))}
      </select></label>
      <button aria-pressed={!mobile} onClick={() => resize(false)}>Desktop</button>
      <button aria-pressed={mobile} onClick={() => resize(true)}>Mobile</button>
    </div>
    {!ready && <p role="status">Attendo l’anteprima da {origin}. Se non si apre, verifica le origini configurate.</p>}
    <div className={styles.table}>
      {src && <iframe ref={frame} title={title} src={src} width={mobile ? 390 : 1280} height={780} sandbox="allow-scripts allow-same-origin" />}
    </div>
  </div>;
}
