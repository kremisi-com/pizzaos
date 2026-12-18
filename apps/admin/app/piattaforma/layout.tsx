import type { ReactNode } from "react";
import { OperationalPage } from "@/composition/operational-page";
import { PlatformProvider } from "@/composition/restaurant-onboarding-pages";

export default function PlatformLayout({ children }: { children: ReactNode }) {
  return <OperationalPage surface="admin" section="platform">
    {identity => <PlatformProvider key={identity.actorId} actorId={identity.actorId}>{children}</PlatformProvider>}
  </OperationalPage>;
}
