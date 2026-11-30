import styles from "./powered-by.module.css";

export function PoweredBy({ source = "client", demo = false }: { readonly source?: string; readonly demo?: boolean }) {
  const destination = new URL("https://www.pizzaos.app");
  destination.search = new URLSearchParams({
    utm_source: demo ? "client_demo" : source,
    utm_medium: "referral",
    utm_campaign: "powered_by",
    utm_content: "client_footer",
  }).toString();
  return <footer className={styles.footer}>Powered by <a href={destination.href} target="_blank" rel="noopener" referrerPolicy="strict-origin-when-cross-origin">PizzaOS</a></footer>;
}
