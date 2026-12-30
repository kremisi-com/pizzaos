"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { RestaurantRegistrationScreen } from "../features/restaurant-onboarding/registration";
import { RestaurantPlatformProvider, RestaurantPlatformScreen, type PlatformSection } from "../features/restaurant-onboarding/platform";
import { restaurantOnboardingApi } from "./api/restaurant-onboarding-api";
import { PlatformIntegrationsScreen } from "../features/platform-integrations";
import { platformIntegrationsApi } from "./api/platform-integrations-api";
import { UnsavedChangesProvider } from "../features/unsaved-changes";

import { releaseApi } from "./api/release-api";

const Releases = dynamic(() => import("../features/release-control"));
const MarketingPage = dynamic(() => import("./site-cms-page"));

export function RegistrationPage() {
  return <RestaurantRegistrationScreen api={restaurantOnboardingApi} />;
}

export function PlatformProvider({ actorId, children, sandboxAvailable }: { actorId: string; children: ReactNode; sandboxAvailable?: boolean }) {
  return <UnsavedChangesProvider><RestaurantPlatformProvider actorId={actorId} api={restaurantOnboardingApi} sandboxAvailable={sandboxAvailable}>{children}</RestaurantPlatformProvider></UnsavedChangesProvider>;
}

export function PlatformPage({ section, selected, demo }: { section: PlatformSection; selected?: string; demo?: string }) {
  return <RestaurantPlatformScreen section={section} selected={selected} demo={demo}
    releases={section === "releases" ? <Releases api={releaseApi} /> : undefined}
    marketing={section === "marketing" ? <MarketingPage /> : undefined}
    integrations={section === "integrations" ? <PlatformIntegrationsScreen api={platformIntegrationsApi} /> : undefined} />;
}
