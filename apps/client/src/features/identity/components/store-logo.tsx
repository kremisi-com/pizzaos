"use client";

import { useState } from "react";
import Image from "next/image";
import { BRAND_ASSETS } from "@pizzaos/brand";
import { BrandLogo } from "@pizzaos/ui";
import { DEFAULT_STORE_LOGO_CROP, STORE_LOGO_FRAME_RATIO, storeLogoImagePath, type IndividualStore } from "@pizzaos/domain";

export type StoreIdentity = Pick<IndividualStore, "id" | "name" | "headerImageId" | "logoImageId" | "logoBackgroundColor" | "logoCrop">;

export function StoreLogo({ store, width, height, className, fit = "contain" }: { store?: StoreIdentity; width: number; height: number; className?: string; fit?: "contain" | "cover" }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const src = store?.logoImageId ? storeLogoImagePath(store.id, store.logoImageId) : undefined;
  if (!src || src === failedSource) return <BrandLogo src={BRAND_ASSETS.logo} width={width} height={height} className={className} />;
  const crop = store?.logoCrop ?? DEFAULT_STORE_LOGO_CROP;
  const position = `${crop.x * 100}% ${crop.y * 100}%`;
  const framed = fit === "cover" || Boolean(store?.logoCrop);
  const image = <Image src={src} alt={store?.name ?? ""} width={width} height={height} className={framed ? undefined : className} unoptimized
    style={framed ? { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: position,
          transform: `scale(${crop.zoom})`, transformOrigin: position } : { maxWidth: "100%", objectFit: "contain", backgroundColor: store?.logoBackgroundColor ?? undefined }} onError={() => setFailedSource(src)} />;
  if (!framed) return image;
  return <span className={className} style={{ display: "inline-block", position: fit === "cover" ? "absolute" : "relative",
    ...(fit === "cover" ? { inset: 0, width: "100%", height: "100%", borderRadius: "inherit" }
      : { width: Math.min(width, height * STORE_LOGO_FRAME_RATIO), height: Math.min(height, width / STORE_LOGO_FRAME_RATIO) }), overflow: "hidden", backgroundColor: store?.logoBackgroundColor ?? undefined }}>{image}</span>;
}
