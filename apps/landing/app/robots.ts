import type { MetadataRoute } from "next";
import { createLandingRobots } from "./seo";
import { isSandbox } from "@/features/showcase/sandbox";

export default function robots(): MetadataRoute.Robots {
  if (isSandbox()) return { rules: { userAgent: "*", disallow: "/" } };
  return createLandingRobots();
}
