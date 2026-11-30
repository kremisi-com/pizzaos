import { runBrowserSuite, reportFailure } from "./run-pnpm-commands.mjs";

// Every current operational configuration has its own fixture and ports.
const configurations = [
  "realtime", "individual", "checkout-alignment", "customer-orders", "group-ordering", "order-calendar",
  "menu-ordering", "inventory-extras", "menu-publication", "stock-policy", "promotions-loyalty",
  "operational-emails", "pilot-extensions", "operational-domains", "store-subdomains",
  "session-demo", "brand-alignment", "store-logo", "store-logo-presentation", "store-header", "store-information", "order-push", "landing-poc",
];

try {
  for (const name of configurations) await runBrowserSuite(name);
} catch (error) { reportFailure(error); }
