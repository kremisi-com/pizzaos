import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Inline only public routing values in the Vercel production artifact.
  // Never serialize the entire environment or credentials into the bundle.
  ...(process.env.VERCEL_ENV === "production" ? {
    env: {
      PIZZAOS_PILOT_ALIASES: process.env.PIZZAOS_PILOT_ALIASES ?? "",
      PIZZAOS_PRODUCTION_MODE: process.env.PIZZAOS_PRODUCTION_MODE ?? "",
      PIZZAOS_COPY_RECEIVER: process.env.PIZZAOS_COPY_RECEIVER ?? "",
      PIZZAOS_RELEASE_TARGET: process.env.PIZZAOS_RELEASE_TARGET ?? "",
      PIZZAOS_ENVIRONMENT: process.env.PIZZAOS_ENVIRONMENT ?? "",
      PIZZAOS_SANDBOX_MODE: process.env.PIZZAOS_SANDBOX_MODE ?? "",
      PIZZAOS_SERVICE_URL: process.env.PIZZAOS_SERVICE_URL ?? "",
      LINK_ADMIN: process.env.LINK_ADMIN ?? "",
      LINK_CLIENT: process.env.LINK_CLIENT ?? "",
    },
  } : {}),
  distDir: process.env.PIZZAOS_BUILD_DIRECTORY ?? ".next",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  transpilePackages: [
    "@pizzaos/brand",
    "@pizzaos/domain",
    "@pizzaos/proxy-network",
    "@pizzaos/mock-data",
    "@pizzaos/testing",
    "@pizzaos/ui"
  ]
};

export default nextConfig;
