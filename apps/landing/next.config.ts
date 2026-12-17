import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
