import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { PrivateInvitation } from "@pizzaos/ui";
import { sandboxMode } from "@/composition/operational-host";

export default async function InvitationPage() {
  if (sandboxMode(await headers()) !== "operational") notFound();
  return <PrivateInvitation endpoint="/api/pilot/auth/sandbox-redeem" />;
}
