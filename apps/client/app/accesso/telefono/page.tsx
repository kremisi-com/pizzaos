import { ContactCompletionShell } from "@/composition/contact-completion-shell";

export default async function ContactPage({ searchParams }: { searchParams: Promise<{ ritorno?: string }> }) {
  const requested = (await searchParams).ritorno;
  const returnTo = typeof requested === "string" && /^\/ordina(?:[/?#]|$)/.test(requested) ? requested : "/ordina";
  return <ContactCompletionShell returnTo={returnTo} />;
}
