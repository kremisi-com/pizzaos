"use client";
import { recipientProposal } from "./api/restaurant-onboarding-api";
import { PersonalProposal } from "../features/restaurant-onboarding/personal-proposal";
export function ProposalPage() {
  return <PersonalProposal api={recipientProposal} />;
}
