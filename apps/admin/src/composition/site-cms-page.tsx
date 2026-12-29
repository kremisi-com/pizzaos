"use client";

import { pilotOrigins } from "@pizzaos/domain";
import { SiteCmsScreen } from "../features/site-cms";
import { siteApi } from "./api/site-api";

export default function MarketingPage() {
  const origin = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://www.pizzaos.app").origin;
  const pilot = origin === pilotOrigins.landing.original && typeof window !== "undefined" && window.location.origin === pilotOrigins.admin.pilot;
  return <SiteCmsScreen api={siteApi} origin={pilot ? pilotOrigins.landing.pilot : origin} />;
}
