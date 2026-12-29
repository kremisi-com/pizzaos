import { metadata, page } from "@/features/showcase/route";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { DemoRequestModal } from "@/features/home/components/demo-request-modal";
import { createDemoSuccessLinks } from "@/features/home/demo-links";
import { operationalSandbox, isSandbox, sandbox, sandboxCredentials } from "@/features/showcase/sandbox";

import { ShellCard } from "@pizzaos/ui";
import { sandboxRiderOrigin } from "@pizzaos/domain";

const home = page(false);
const homeMetadata = metadata(false);
export async function generateMetadata(props: Parameters<typeof homeMetadata>[0]) {
  return isSandbox() ? {} : homeMetadata(props);
}

export default async function LandingPage(props: Parameters<typeof home>[0]) {
  if (!isSandbox()) return home(props);
  const host = (await headers()).get("host");
  if (operationalSandbox() && host?.toLowerCase() === new URL(sandbox.origin).host) {
    return <main data-sandbox-release={process.env.PIZZAOS_SANDBOX_RELEASE_ID}
      style={{ maxWidth: "32rem", margin: "10vh auto", padding: "1rem" }}>
      <ShellCard title="Accesso su invito">
        <p>Per entrare nella Sandbox PizzaOS apri il tuo invito personale. Se hai già effettuato l’accesso, scegli la tua area.</p>
        <nav style={{ display: "grid", gap: "1rem" }}>
          <a href={sandbox.admin}>Gestionale</a>
          <a href={sandbox.client}>Cliente</a>
          <a href={sandboxRiderOrigin}>Rider</a>
        </nav>
      </ShellCard>
    </main>;
  }
  if (!sandboxCredentials(host)) notFound();
  return (
    <main data-sandbox-release={process.env.PIZZAOS_SANDBOX_RELEASE_ID}>
      <DemoRequestModal standalone isOpen demoLinks={createDemoSuccessLinks({
        clientHref: sandbox.client, adminHref: sandbox.admin,
      })} />
    </main>
  );
}
