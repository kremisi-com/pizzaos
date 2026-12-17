"use client";

import { SiteCmsScreen } from "../features/site-cms";
import { siteApi } from "./api/site-api";

export default function MarketingPage() {
  const origin = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://www.pizzaos.app").origin;
  return <SiteCmsScreen api={siteApi} origin={origin} />;
}
