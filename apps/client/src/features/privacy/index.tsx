import styles from "./privacy.module.css";

// Stable ordering store ID. Never select a controller from the display name or a return URL.
export function PrivacyLinks({ storeId }: { storeId?: string }) {
  return <div className={styles.links}>
    <a href="/privacy/pizzaos.pdf" target="_blank" rel="noopener noreferrer">Privacy Policy PizzaOS</a>
    {storeId === "verifica-online" &&
      <a href="/privacy/la-pizza-speciale.pdf" target="_blank" rel="noopener noreferrer">Privacy La Pizza Speciale</a>}
  </div>;
}
