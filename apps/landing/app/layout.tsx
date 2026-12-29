import { getThemeClass, getThemeStyleVariables } from "@pizzaos/brand";

import type { Metadata, Viewport } from "next";

import type { CSSProperties, ReactElement, ReactNode } from "react";
import "./globals.css";
import { deployedDestinations } from "../src/features/showcase/destinations";
import { operationalSandbox, isSandbox, sandboxRoutingValid } from "../src/features/showcase/sandbox";
import { landingMetadata, landingViewport } from "./seo";

// Next loads the layout while collecting page data, before aliases can move.
if (isSandbox()) {
  if (!sandboxRoutingValid()) throw new Error("Destinazioni landing Sandbox non verificate.");
} else if (process.env.VERCEL_ENV === "production") deployedDestinations();

export const metadata: Metadata = isSandbox()
  ? { title: operationalSandbox() ? "Accesso su invito" : "Accesso demo", robots: { index: false, follow: false }, referrer: "origin" }
  : landingMetadata;
export const viewport: Viewport = landingViewport;

interface RootLayoutProps {
  readonly children: ReactNode;
}

export default function RootLayout(props: RootLayoutProps): ReactElement {
  const surface = "landing";

  return (
    <html lang="it">
      <head>
        {!isSandbox() && <>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans:wght@400;500;600;700&display=swap" />
        </>}
      </head>
      <body
        className={getThemeClass(surface)}
        style={getThemeStyleVariables(surface) as CSSProperties}
      >
        {props.children}
      </body>
    </html>
  );
}
