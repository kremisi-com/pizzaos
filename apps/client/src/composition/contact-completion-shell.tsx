"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { ContactCompletionScreen } from "../features/identity/components/contact-completion-screen";
import { createIndividualApi } from "./api/individual-api";
import { createCustomerContactApi } from "./api/customer-contact-api";
import { createPhoneVerificationApi } from "./api/phone-verification-api";

export function ContactCompletionShell({ returnTo }: { returnTo: string }) {
  const target = new URL(returnTo, "https://pizzaos.app");
  const storeId = target.pathname === "/ordina/checkout" ? target.searchParams.get("sede") ?? undefined : undefined;
  const api = useMemo(() => createIndividualApi(), []);
  const contactApi = useMemo(() => createCustomerContactApi(storeId), [storeId]);
  const verificationApi = useMemo(() => createPhoneVerificationApi(storeId), [storeId]);
  const router = useRouter();
  return <ContactCompletionScreen key={returnTo} api={api} contactApi={contactApi} verificationApi={verificationApi} returnTo={returnTo} onContinue={router.replace} />;
}
