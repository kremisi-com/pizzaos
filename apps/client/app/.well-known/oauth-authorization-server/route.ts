import { forwardCustomerOAuth } from "@/composition/customer-oauth-proxy";

export const dynamic = "force-dynamic";
export function GET(request: Request) {
  return forwardCustomerOAuth(request, "metadata", false);
}
