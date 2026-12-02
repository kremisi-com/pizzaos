import { defineConfig } from "@playwright/test";
import checkout from "./playwright.checkout-alignment.config";

export default defineConfig({ ...checkout, testMatch: ["checkout-profile.spec.ts"], outputDir: "test-results/checkout-profile" });
