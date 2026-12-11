import { customerOAuthInteractionId } from "@/composition/customer-oauth-proxy";
import { notFound, redirect } from "next/navigation";

export default async function CustomerConnectionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!customerOAuthInteractionId.test(id)) notFound();
  redirect(`/oauth/mcp/customer/interaction/${id}`);
}
