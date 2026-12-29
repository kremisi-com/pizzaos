import { metadata, page } from "@/features/showcase/route";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { DemoRequestModal } from "@/features/home/components/demo-request-modal";
import { createDemoSuccessLinks } from "@/features/home/demo-links";
import { isSandbox, sandbox, sandboxCredentials } from "@/features/showcase/sandbox";

const home = page(false);
const homeMetadata = metadata(false);
export async function generateMetadata(props: Parameters<typeof homeMetadata>[0]) {
  return isSandbox() ? {} : homeMetadata(props);
}

export default async function LandingPage(props: Parameters<typeof home>[0]) {
  if (!isSandbox()) return home(props);
  if (!sandboxCredentials((await headers()).get("host"))) notFound();
  return (
    <main data-sandbox-release={process.env.PIZZAOS_SANDBOX_RELEASE_ID}>
      <DemoRequestModal standalone isOpen demoLinks={createDemoSuccessLinks({
        clientHref: sandbox.client, adminHref: sandbox.admin,
      })} />
    </main>
  );
}
