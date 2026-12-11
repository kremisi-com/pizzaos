import { runBrowserSuite, reportFailure } from "./run-pnpm-commands.mjs";

// Every current operational configuration has its own fixture and ports.
const configurations = [
  "realtime", "individual", "checkout-alignment", "checkout-profile", "checkout-timing", "customer-orders", "order-modification", "group-ordering", "order-calendar", "operational-board",
  "menu-ordering", "inventory-extras", "menu-publication", "stock-policy", "promotions-loyalty", "customer-marketing",
  "operational-emails", "pilot-extensions", "operational-domains", "store-subdomains",
  "session-demo", "brand-alignment", "store-logo", "store-logo-presentation", "store-header", "store-information", "store-client-palette", "order-push", "landing-poc",
];

try {
  for (const name of configurations) await runBrowserSuite(name);
} catch (error) { reportFailure(error); }
