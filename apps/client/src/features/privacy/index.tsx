import { storePrivacyPath } from "@pizzaos/domain";
export { DocumentForm, useOrderDocuments } from "./document-form";
import styles from "./privacy.module.css";

// Stable ordering store ID. Never select a controller from the display name or a return URL.
export function PrivacyLinks({ storeId, checkout }: { storeId?: string; checkout?: boolean }) {
  const notice = storePrivacyPath(storeId);
  return <div className={checkout && notice ? styles.checkout : styles.links}>
    <a href="/privacy/pizzaos.pdf" target="_blank" rel="noopener noreferrer">Privacy Policy PizzaOS</a>
    {notice &&
      <a href={notice} target="_blank" rel="noopener noreferrer">Privacy La Pizza Speciale</a>}
  </div>;
}
