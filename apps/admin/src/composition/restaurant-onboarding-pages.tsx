"use client";

import { RestaurantRegistrationScreen } from "../features/restaurant-onboarding/registration";
import { RestaurantPlatformScreen } from "../features/restaurant-onboarding/platform";
import { restaurantOnboardingApi } from "./api/restaurant-onboarding-api";

export function RegistrationPage() {
  return <RestaurantRegistrationScreen api={restaurantOnboardingApi} />;
}

export function PlatformPage() {
  return <RestaurantPlatformScreen api={restaurantOnboardingApi} />;
}
