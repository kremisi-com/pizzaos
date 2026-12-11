"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { ContactCompletionScreen } from "../features/identity/components/contact-completion-screen";
import { createIndividualApi } from "./api/individual-api";
import { createCustomerContactApi } from "./api/customer-contact-api";
import { createPhoneVerificationApi } from "./api/phone-verification-api";

export function ContactCompletionShell({ returnTo }: { returnTo: string }) {
  const api = useMemo(() => createIndividualApi(), []);
  const contactApi = useMemo(() => createCustomerContactApi(), []);
  const verificationApi = useMemo(() => createPhoneVerificationApi(), []);
  const router = useRouter();
  return <ContactCompletionScreen api={api} contactApi={contactApi} verificationApi={verificationApi} returnTo={returnTo} onContinue={router.replace} />;
}
