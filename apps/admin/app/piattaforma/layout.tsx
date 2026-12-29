import type { ReactNode } from "react";
import { OperationalPage } from "@/composition/operational-page";
import { PlatformProvider } from "@/composition/restaurant-onboarding-pages";

export default function PlatformLayout({ children }: { children: ReactNode }) {
  const sandboxAvailable = process.env.PIZZAOS_RELEASE_TARGET === "pilot" &&
    process.env.PIZZAOS_ENVIRONMENT === "test" && process.env.PIZZAOS_SANDBOX_DEMO_AVAILABLE === "enabled";
  return <OperationalPage surface="admin" section="platform">
    {identity => <PlatformProvider key={identity.actorId} actorId={identity.actorId} sandboxAvailable={sandboxAvailable}>{children}</PlatformProvider>}
  </OperationalPage>;
}
