import { defineConfig } from "@playwright/test";
import base from "./playwright.store-logo.config";

export default defineConfig({ ...base, testMatch: "store-logo-presentation.spec.ts", outputDir: "test-results/store-logo-presentation" });
