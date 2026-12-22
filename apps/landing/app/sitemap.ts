import type { MetadataRoute } from "next";
import { createLandingSitemap } from "./seo";

import { readSite } from "../src/features/showcase/server";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { content } = await readSite();
  return createLandingSitemap(content);
}
