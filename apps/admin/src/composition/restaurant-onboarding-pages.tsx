"use client";

import type { ReactNode } from "react";
import { RestaurantRegistrationScreen } from "../features/restaurant-onboarding/registration";
import { RestaurantPlatformProvider, RestaurantPlatformScreen, type PlatformSection } from "../features/restaurant-onboarding/platform";
import { restaurantOnboardingApi } from "./api/restaurant-onboarding-api";

export function RegistrationPage() {
  return <RestaurantRegistrationScreen api={restaurantOnboardingApi} />;
}

export function PlatformProvider({ children }: { children: ReactNode }) {
  return <RestaurantPlatformProvider api={restaurantOnboardingApi}>{children}</RestaurantPlatformProvider>;
}

export function PlatformPage({ section, selected }: { section: PlatformSection; selected?: string }) {
  return <RestaurantPlatformScreen section={section} selected={selected} />;
}
