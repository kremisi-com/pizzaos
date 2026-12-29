import type { MetadataRoute } from "next";
import { createLandingSitemap } from "./seo";

import { readSite } from "../src/features/showcase/server";
import { isSandbox } from "@/features/showcase/sandbox";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (isSandbox()) return [];
  const { content } = await readSite();
  return createLandingSitemap(content);
}
