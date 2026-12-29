import { createHash } from "node:crypto";
import { getThemeClass, getClientThemeStyleVariables } from "@pizzaos/brand";
import { BottomNav } from "@/features/navigation/BottomNav";
import { ClientApiProvider } from "@/composition/api/client-api-provider";
import type { Metadata } from "next";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import "./globals.css";
import { GoogleTag } from "./google-tag";
import { MicrosoftClarity } from "./microsoft-clarity";
import { cookies, headers } from "next/headers";
import { getExperienceMode } from "@/composition/session-mode";
import { checkOrderingSite, resolveClientHost, getOrderingSiteIdentity, sandboxMode } from "@/composition/ordering-host";
import { redirect } from "next/navigation";
import { sandboxDemoOrigins } from "@pizzaos/domain";
import { SignOutButton } from "@/features/identity/components/sign-in-screen";
import demoStyles from "@/composition/demo-banner.module.css";
import { ClientThemeProvider } from "@/composition/client-theme-provider";
import { OrderingDataProvider } from "@/composition/ordering-data";
import { PoweredBy } from "@/composition/powered-by";
import { PageLoadingPresentation } from "@/features/loading";

export const metadata: Metadata = {
  title: "PizzaOS Client",
  description: "Ordina con PizzaOS"
};

interface RootLayoutProps
{
  readonly children: ReactNode;
}

export default async function RootLayout(props: RootLayoutProps): Promise<ReactElement>
{
  const surface = "client";
  const requestHeaders = await headers();
  const host = await resolveClientHost(requestHeaders);
  const site = host?.storefront ? host.site ?? await checkOrderingSite(host.origin, requestHeaders)
    : !host && process.env.PIZZAOS_ORDERING_DOMAIN ? "unassigned" : "ready";
  const jar = await cookies();
  const demo = site === "ready" && !host?.storefront && await getExperienceMode(requestHeaders, jar.toString()) === "demo";
  const mode = sandboxMode(requestHeaders);
  const sandbox = mode !== "off";
  const invitation = mode === "operational" && requestHeaders.get("x-pizzaos-invitation") === "1";
  if (mode === "blocked" || (mode === "demo" && !demo)) redirect(sandboxDemoOrigins.landing);
  const sandboxActor = mode === "operational" && !invitation ? requestHeaders.get("x-pizzaos-sandbox-actor") ?? undefined : undefined;
  if (mode === "operational" && !invitation && !sandboxActor) redirect("/invito");
  const cartScope = sandboxActor ? createHash("sha256").update("sandbox-account-cart:" + sandboxActor).digest("hex") : undefined;
  const session = mode === "demo" && jar.get("__Host-pizzaos.demo-session")?.value;
  const scope = session ? createHash("sha256").update("sandbox-view:" + session).digest("hex") : undefined;

  const themeStore = !demo && site === "ready" && host?.storefront ? await getOrderingSiteIdentity(host.origin, requestHeaders) : undefined;
  const privateOrderPage = site === "hidden" && requestHeaders.get("x-pizzaos-private-order-page") === "1";

  return (
    <html lang="it">
      <body
        className={getThemeClass(surface)}
        data-sandbox-operational={mode === "operational" ? "1" : undefined}
        data-sandbox-cart={cartScope}
        data-sandbox-demo={scope}
        style={{
          ...(getClientThemeStyleVariables(themeStore?.clientPalette) as CSSProperties),
          minHeight: "var(--client-page-min-height, 100vh)",
          display: "flex",
          flexDirection: "column"
        }}
      >
        <OrderingDataProvider sandboxActor={sandboxActor} enabled={!invitation && !demo && site === "ready"}>
        <ClientThemeProvider enabled={!invitation && !demo && site === "ready"} initialStore={themeStore}>
        {demo && <aside className={demoStyles.banner} aria-label="Modalità demo"><p><strong>Modalità demo</strong> · Dati fittizi e pagamenti simulati</p><SignOutButton /></aside>}
        <main style={{ flex: 1 }}>
          <div data-client-route style={{ display: "contents" }}>
          {site === "ready" || privateOrderPage ? (demo ? <ClientApiProvider>{props.children}</ClientApiProvider> : props.children) :
            <section style={{ maxWidth: "36rem", margin: "4rem auto", padding: "0 1.5rem" }}>
              <h1>{site === "unassigned" ? "Sito ordini non configurato" : "Sito ordini temporaneamente non disponibile"}</h1>
              <p>{site === "unassigned" ? "Verifica l’indirizzo con il ristorante." : "Riprova tra qualche minuto."}</p>
            </section>}
          </div>
          <PageLoadingPresentation />
        </main>
        <PoweredBy source={site === "ready" && host?.storefront ? new URL(host.origin).hostname : undefined} demo={demo} sandbox={sandbox} />
        {!invitation && site === "ready" && <BottomNav live={!demo} />}
        </ClientThemeProvider>
        </OrderingDataProvider>
        {!sandbox && <><GoogleTag /><MicrosoftClarity /></>}
      </body>
    </html>
  );
}
