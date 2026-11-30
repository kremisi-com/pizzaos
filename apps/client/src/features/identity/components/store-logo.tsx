"use client";

import { useState } from "react";
import Image from "next/image";
import { BRAND_ASSETS } from "@pizzaos/brand";
import { BrandLogo } from "@pizzaos/ui";
import { storeLogoImagePath, type IndividualStore } from "@pizzaos/domain";

export type StoreIdentity = Pick<IndividualStore, "id" | "name" | "logoImageId">;

export function StoreLogo({ store, width, height, className }: { store?: StoreIdentity; width: number; height: number; className?: string }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  const src = store?.logoImageId ? storeLogoImagePath(store.id, store.logoImageId) : undefined;
  return src && src !== failedSource
    ? <Image src={src} alt={store?.name ?? ""} width={width} height={height} className={className} unoptimized
      style={{ maxWidth: "100%", objectFit: "contain" }} onError={() => setFailedSource(src)} />
    : <BrandLogo src={BRAND_ASSETS.logo} width={width} height={height} className={className} />;
}
