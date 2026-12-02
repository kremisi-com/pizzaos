import { defineConfig } from "@playwright/test";
import customerOrders from "./playwright.customer-orders.config";

export default defineConfig({ ...customerOrders, testMatch: "order-modification.spec.ts", outputDir: "test-results/order-modification" });
