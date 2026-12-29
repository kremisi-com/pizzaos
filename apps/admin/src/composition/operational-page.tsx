import { pilotOrigins } from "@pizzaos/domain";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getOperationalAccess, getOperationalIdentity, type OperationalIdentity } from "./operational-access";
import { resolveOperationalHost, sandboxMode, type OperationalSurface } from "./operational-host";
import { SignInScreen, SignOutButton } from "../features/identity/components/sign-in-screen";
import styles from "./pilot-extensions.module.css";
import { OperationalServiceError } from "./operational-service-error";
import { hasRestaurantRegistration } from "./restaurant-registration-access";

export function riderHref(origin?: string) {
  const configured = process.env.PIZZAOS_RIDER_ORIGIN?.trim();
  return origin === pilotOrigins.admin.pilot && configured === pilotOrigins.rider.original
    ? pilotOrigins.rider.pilot : configured || "/rider";
}

export async function getRequestOperationalHost() {
  const requestHeaders = await headers();
  const authority = requestHeaders.get("host") ?? "localhost";
  return resolveOperationalHost({ url: `http://${authority}`, headers: new Headers(requestHeaders) });
}

/** Page access is checked independently of middleware; APIs enforce their own permissions. */
export async function OperationalPage({ surface, children, storeId, section, returnTo, createStore = false, requireStoreAccess = false }: {
  surface: OperationalSurface;
  children: ReactNode | ((identity: Extract<OperationalIdentity, { storeIds: string[] }>) => ReactNode);
  storeId?: string;
  returnTo?: string;
  section?: "operations" | "platform";
  createStore?: boolean;
  requireStoreAccess?: boolean;
}) {
  const host = await getRequestOperationalHost();
  if (!host) return <main className={styles.panels}><h1>Servizio non disponibile</h1><p>Questo indirizzo non è configurato.</p></main>;
  if (host.separateHosts && host.surface !== surface) redirect("/");
  const cookieHeader = (await cookies()).toString();
  const identity = await getOperationalIdentity(surface, cookieHeader, host.origin);
  const { access } = identity;
  if (access === "allowed" && "superadmin" in identity) {
    if (section === "platform" && !identity.superadmin) redirect("/operazioni");
    if (section === "operations" && identity.superadmin && !storeId && !createStore) redirect("/piattaforma");
    if (requireStoreAccess && (!storeId || !identity.superadmin && !identity.storeIds.includes(storeId))) redirect("/operazioni/ordini");
    return typeof children === "function" ? children(identity) : children;
  }
  const operational = sandboxMode(await headers()) === "operational";
  if (operational && access === "anonymous") redirect("/invito");
  // Keep the original single-host local/preview entry useful for rider-only accounts.
  if (access === "denied" && surface === "admin" && !host.separateHosts
    && await getOperationalAccess("rider", cookieHeader, host.origin) === "allowed") redirect("/rider");
  if (!operational && access === "denied" && section === "operations" && await hasRestaurantRegistration(cookieHeader, host.origin)) redirect("/registrazione");
  const label = surface === "rider" ? "rider" : "ristorante";
  if (access === "anonymous" && surface === "admin" && returnTo) return <SignInScreen returnTo={returnTo} />;
  if (access === "anonymous") return <main className={styles.panels}><h1>Accesso {label}</h1><p>Accedi con l&apos;email abilitata per questa area.</p><a href={surface === "rider" ? "/accesso?area=rider" : "/accesso"}>Accedi con Google o email</a></main>;
  if (access === "denied") return <main className={styles.panels}><h1>Accesso non abilitato</h1><p>Il tuo account non è abilitato per l&apos;area {label}. Contatta il ristorante o l&apos;amministratore PizzaOS.</p><SignOutButton allowDemo={surface === "admin"} /></main>;
  return <OperationalServiceError />;
}
