import type { MetadataRoute } from "next";
import { createLandingManifest } from "./seo";
import { isSandbox } from "@/features/showcase/sandbox";

export default function manifest(): MetadataRoute.Manifest {
  if (isSandbox()) return {};
  return createLandingManifest();
}
