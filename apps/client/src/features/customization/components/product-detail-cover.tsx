"use client";

import { menuImagePath } from "@pizzaos/domain";
import Image from "next/image";
import { useState, type ReactNode } from "react";
import styles from "./product-detail-cover.module.css";

/** Published product photography, independent of customization previews. */
export function ProductDetailCover({ storeId, imageId, children }: {
  storeId: string;
  imageId?: string;
  children: ReactNode;
}) {
  const src = imageId ? menuImagePath(storeId, imageId) : undefined;
  const [failedSrc, setFailedSrc] = useState<string>();
  if (!src || src === failedSrc) return children;

  return <div className={styles.header}>
    <div className={styles.cover}>
      <Image src={src} alt="" fill unoptimized sizes="(max-width: 545px) 100vw, 545px"
        onError={() => setFailedSrc(src)} />
    </div>
    <div className={styles.content}>{children}</div>
  </div>;
}
