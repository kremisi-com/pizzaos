import type { Metadata } from "next";
import Image from "next/image";
import { PrivacyDocument } from "./privacy-document";
import { POLICY_LINKS } from "@/features/home/policy-links";
import styles from "./page.module.css";

const { privacy } = POLICY_LINKS;

export const metadata: Metadata = {
  title: privacy.title,
  description: privacy.label,
  alternates: { canonical: "/privacy" },
  openGraph: null,
  twitter: null,
  referrer: "no-referrer",
};

export default function PrivacyPage() {
  return (
    <main className={styles.page}>
      <a href="/" aria-label="PizzaOS home">
        <Image src="/brand/logo-horizontal-color.svg" alt="PizzaOS" width={188} height={47} />
      </a>
      <h1>{privacy.title}</h1>
      <PrivacyDocument />
    </main>
  );
}
