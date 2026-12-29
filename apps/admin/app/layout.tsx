import { createHash } from "node:crypto";
import { getThemeClass, getThemeStyleVariables } from "@pizzaos/brand";
import type { Metadata } from "next";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import "./globals.css";
import { GoogleTag } from "./google-tag";
import { MicrosoftClarity } from "./microsoft-clarity";
import { cookies, headers } from "next/headers";
import { getExperienceMode } from "@/composition/session-mode";
import { SignOutButton } from "@/features/identity/components/sign-in-screen";
import demoStyles from "@/composition/demo-banner.module.css";
import { getRequestOperationalHost } from "@/composition/operational-page";
import { AdminToastProvider } from "@/composition/admin-toast";
import { redirect } from "next/navigation";
import { sandboxDemoOrigins } from "@pizzaos/domain";
import { sandboxMode } from "@/composition/operational-host";

export async function generateMetadata(): Promise<Metadata> {
  const host = await getRequestOperationalHost();
  return host?.surface === "rider"
    ? { title: "PizzaOS Rider", description: "Gestisci le tue consegne con PizzaOS" }
    : { title: "PizzaOS Admin", description: "Gestisci il tuo ristorante con PizzaOS" };
}

interface RootLayoutProps
{
  readonly children: ReactNode;
}

export default async function RootLayout(props: RootLayoutProps): Promise<ReactElement>
{
  const surface = "admin";
  const host = await getRequestOperationalHost();
  const requestHeaders = await headers();
  const mode = sandboxMode(requestHeaders);
  const sandbox = mode !== "off";
  const privatePage = !sandbox && requestHeaders.get("x-pizzaos-private-page") === "1";
  const jar = await cookies();
  const demo = !privatePage && host?.surface === "admin" && await getExperienceMode(requestHeaders, jar.toString(), host.origin) === "demo";
  if (mode === "blocked" || (mode === "demo" && !demo)) redirect(sandboxDemoOrigins.landing);
  const session = mode === "demo" && jar.get("__Host-pizzaos.demo-session")?.value;
  const scope = session ? createHash("sha256").update("sandbox-view:" + session).digest("hex") : undefined;

  return (
    <html lang="it">
      <body
        className={`${getThemeClass(surface)}${demo ? ` ${demoStyles.demoBody}` : ""}`}
        data-sandbox-operational={mode === "operational" ? "1" : undefined}
        data-sandbox-demo={scope}
        style={getThemeStyleVariables(surface) as CSSProperties}
      >
        <AdminToastProvider>
          {demo && <aside className={demoStyles.banner} aria-label="Modalità demo"><p><strong>Modalità demo</strong> · Dati fittizi e operazioni simulate</p><SignOutButton /></aside>}
          {props.children}
        </AdminToastProvider>
        {!privatePage && !sandbox && <><GoogleTag /><MicrosoftClarity /></>}
      </body>
    </html>
  );
}
