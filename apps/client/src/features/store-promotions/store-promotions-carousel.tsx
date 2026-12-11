"use client";

import Image from "next/image";
import { storePromotionImagePath, storePromotionLinkPath, type PublicStorePromotion, type StorePromotionsClientApi } from "@pizzaos/domain";
import { useEffect, useRef, useState } from "react";
import styles from "./store-promotions.module.css";
import { promotionBoundaryDelay } from "./promotion-model";

export function StorePromotionsCarousel({ api, storeId, refreshVersion = 0 }: {
  api: StorePromotionsClientApi; storeId: string; refreshVersion?: number;
}) {
  const [result, setResult] = useState<{ storeId: string; items: PublicStorePromotion[] } | null>(null);
  const [active, setActive] = useState(0);
  const [clockTick, setClockTick] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => { if (track.current) track.current.scrollLeft = 0; setActive(0); }, [result]);
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const request = api.schedule ? api.schedule(storeId) : api.list(storeId).then(items => ({ items, nextChangeAt: null, serverNow: undefined }));
    void request.then(({ items, nextChangeAt, serverNow }) => { if (current) {
      setResult({ storeId, items: items.filter(item => item.inHome) }); setActive(0);
      if (nextChangeAt) timer = setTimeout(() => setClockTick(value => value + 1), promotionBoundaryDelay(nextChangeAt, serverNow));
    } })
      .catch(() => { if (current) setResult(null); });
    return () => { current = false; if (timer !== undefined) clearTimeout(timer); };
  }, [api, storeId, refreshVersion, clockTick]);
  const items = result?.storeId === storeId ? result.items : [];
  if (!items.length) return null;
  function move(index: number) {
    const slide = track.current?.children[index];
    if (slide instanceof HTMLElement) track.current?.scrollTo({ left: slide.offsetLeft, behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  return <section className={styles.carousel} aria-label="Promozioni">
    <div className={styles.track} ref={track} role="region" aria-label="Promozioni disponibili" tabIndex={0}
      onKeyDown={event => {
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); move(Math.max(0, Math.min(items.length - 1, active + (event.key === "ArrowRight" ? 1 : -1)))); }
      }}
      onScroll={() => {
        const element = track.current; if (!element) return;
        const step = element.children[0]?.getBoundingClientRect().width ?? element.clientWidth;
        setActive(Math.min(items.length - 1, Math.max(0, Math.round(element.scrollLeft / (step + 12)))));
      }}>
      {items.map((promotion, index) => <a className={styles.banner} key={promotion.id}
        href={promotion.kind === "category" ? storePromotionLinkPath(storeId, promotion.id) : `/ordina/promozioni/${encodeURIComponent(promotion.id)}?sede=${encodeURIComponent(storeId)}`}
        aria-label={`${promotion.title}, promozione ${index + 1} di ${items.length}`}>
        {promotion.imageId && <Image unoptimized fill className={styles.bannerImage} src={storePromotionImagePath(storeId, promotion.imageId)} alt=""
          style={{ objectPosition: `${promotion.imagePosition.x * 100}% ${promotion.imagePosition.y * 100}%` }} />}
        <div className={styles.bannerText}><h2>{promotion.title}</h2><p>{promotion.caption}</p></div>
      </a>)}
    </div>
    <div className={styles.controls}>
      <div className={styles.dots} aria-label="Seleziona promozione">{items.length > 1 && items.map((item, index) => <button key={item.id} type="button"
        className={index === active ? styles.activeDot : styles.dot} aria-label={`Mostra promozione ${index + 1}: ${item.title}`}
        aria-current={index === active ? "true" : undefined} onClick={() => move(index)} />)}</div>
      <a href={`/ordina/promozioni?sede=${encodeURIComponent(storeId)}`}>Visualizza promozioni <span aria-hidden="true">→</span></a>
    </div>
  </section>;
}
