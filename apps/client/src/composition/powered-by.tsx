import styles from "./powered-by.module.css";
import { sandboxDemoOrigins } from "@pizzaos/domain";

export function PoweredBy({ source = "client", demo = false, sandbox = false }: { readonly source?: string; readonly demo?: boolean; readonly sandbox?: boolean }) {
  const destination = new URL(sandbox ? sandboxDemoOrigins.landing : "https://www.pizzaos.app");
  if (!sandbox) destination.search = new URLSearchParams({
    utm_source: demo ? "client_demo" : source,
    utm_medium: "referral",
    utm_campaign: "powered_by",
    utm_content: "client_footer",
  }).toString();
  return <footer className={styles.footer}>Powered by <a href={destination.href} target="_blank" rel="noopener" referrerPolicy="strict-origin-when-cross-origin">PizzaOS</a></footer>;
}
