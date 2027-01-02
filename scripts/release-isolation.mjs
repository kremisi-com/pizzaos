import { isDeepStrictEqual } from "node:util";
import { destinations } from "./commercial-preflight.mjs";
import { pilotProjects } from "./pilot-release.mjs";

const pilotHost = "ep-twilight-firefly-bge9si4x.c-9.eu-central-1.aws.neon.tech";
function requireBinding(ok) {
  if (!ok) throw new Error("Ambiente di rilascio non verificabile.");
}

export function pilotAliasMode(value) {
  requireBinding([undefined, "", "enabled", "dedicated"].includes(value));
  return value || "original";
}

// Pin non-secret destinations for this deployment only, including server rendering.
const both = pairs => pairs.flatMap(pair => ["--build-env", pair, "--env", pair]);
const pilotMode = ["PIZZAOS_RELEASE_TARGET=pilot", "PIZZAOS_ENVIRONMENT=test"];

export function pilotLandingArgs() {
  return both([...pilotMode, "PIZZAOS_SERVICE_URL=https://api.pizzaos.app",
    "LINK_ADMIN=https://admin.pizzaos.app/poc", "LINK_CLIENT=https://client.pizzaos.app/poc"]);
}

export function pilotDestinationArgs(project, aliases) {
  requireBinding(pilotProjects.some(candidate => candidate.name === project));
  if (pilotAliasMode(aliases) !== "dedicated") {
    if (project === "pizzaos-landing") return pilotLandingArgs();
    if (project === "pizzaos-api") return ["--env", "PIZZAOS_RELEASE_TARGET=pilot",
      "--env", "PIZZAOS_MCP_ORIGIN=https://api.pizzaos.app"];
    return both(pilotMode);
  }
  const domain = "pilot.pizzaos.app";
  const api = "https://api." + domain;
  const admin = "https://admin." + domain;
  const rider = "https://rider." + domain;
  const client = "https://client." + domain;
  const common = [...pilotMode, "PIZZAOS_PILOT_ALIASES=dedicated"];
  const ordering = "PIZZAOS_ORDERING_DOMAIN=" + domain;
  if (project === "pizzaos-api") return both([...common, ordering,
    "PIZZAOS_ALLOWED_ORIGINS=" + [admin, rider, client].join(","),
    "PIZZAOS_ORDERING_AUTH_ORIGIN=" + client, "PIZZAOS_ONBOARDING_ORIGIN=" + admin,
    "PIZZAOS_SITE_MEDIA_ORIGIN=" + api, "PIZZAOS_MCP_ORIGIN=" + api,
    "PIZZAOS_DEMO_LANDING_ORIGIN=https://" + domain]);
  const web = [...common, "PIZZAOS_SERVICE_URL=" + api];
  if (project === "pizzaos-landing") return both([...web,
    "LINK_ADMIN=" + admin + "/poc", "LINK_CLIENT=" + client + "/poc"]);
  return both([...web, ordering, ...(project === "pizzaos-admin"
    ? ["PIZZAOS_APP_ORIGIN=" + admin, "PIZZAOS_RIDER_ORIGIN=" + rider]
    : ["PIZZAOS_APP_ORIGIN=" + client])]);
}

export function assertPilot(env) {
  pilotAliasMode(env.PIZZAOS_PILOT_ALIASES);
  requireBinding(env.PIZZAOS_RELEASE_TARGET === "pilot" &&
    env.PIZZAOS_EXPECTED_ENVIRONMENT === "test" &&
    (env.PIZZAOS_ENVIRONMENT === undefined || env.PIZZAOS_ENVIRONMENT === "test") &&
    env.PIZZAOS_EXPECTED_DATABASE_HOST === pilotHost &&
    env.PIZZAOS_EXPECTED_DATABASE_NAME === "pizzaos_test" &&
    env.GITHUB_REF === "refs/heads/main");
}

const hosts = ["admin", "client", "rider", "api", "landing", "media"];
const projects = ["apiProject", "adminProject", "clientProject", "landingProject"];
const resources = [...projects, "databaseBranch", "mediaBucket", "analyticsWarehouse",
  "googleTag", "clarity", "stripeAccount", "stripeWebhook", "notificationSink",
  "oauthClient", "releaseEnvironment", "releaseQueue", "releaseLedger"];
const fingerprints = ["session", "proxy", "database", "migration", "media", "stripe",
  "webhook", "notifications", "push", "oauth", "analytics", "deployment", "demoHandoff"];

function exact(record, fields) {
  requireBinding(record && typeof record === "object" && !Array.isArray(record) &&
    isDeepStrictEqual(Object.keys(record).sort(), [...fields].sort()));
}

// Redacted, canonical provider identifiers only. No provider clients or publish capability.
export function planCommercialRelease(target, sha, inventory, observed) {
  requireBinding(["sandbox", "production"].includes(target) && typeof sha === "string" && /^[a-f0-9]{40}$/.test(sha));
  exact(inventory, ["pilot", "sandbox", "production"]);
  const seen = new Set();
  function reserve(value, pattern) {
    requireBinding(typeof value === "string" && pattern.test(value) && !seen.has(value.toLowerCase()));
    seen.add(value.toLowerCase());
  }
  for (const name of ["pilot", "sandbox", "production"]) {
    const profile = inventory[name];
    exact(profile, ["hosts", "resources", "fingerprints", "databaseHost"]);
    exact(profile.hosts, hosts);
    exact(profile.resources, resources);
    exact(profile.fingerprints, fingerprints);
    requireBinding(typeof profile.databaseHost === "string" && !/-pooler\./.test(profile.databaseHost));
    for (const host of [...Object.values(profile.hosts), profile.databaseHost]) {
      reserve(host, /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/);
    }
    for (const id of Object.values(profile.resources)) reserve(id, /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,127}$/);
    for (const digest of Object.values(profile.fingerprints)) reserve(digest, /^[a-f0-9]{64}$/);
  }
  const { pilot, production, sandbox } = inventory;
  requireBinding(pilot.databaseHost === pilotHost &&
    pilot.resources.releaseEnvironment === "Production" &&
    pilot.resources.releaseQueue === "pizzaos-pilot-release" &&
    pilot.resources.googleTag === "G-6SN8XE5KY1" &&
    projects.every((key, index) => pilot.resources[key] === pilotProjects[index].id));
  for (const [name, destination] of Object.entries(destinations)) {
    const { resources, databaseHost } = inventory[name];
    requireBinding(databaseHost === destination.databaseHost &&
      resources.releaseEnvironment === "pizzaos-" + name &&
      resources.releaseQueue === "pizzaos-" + name + "-release" &&
      projects.every(key => resources[key] === destination[key.slice(0, -"Project".length)]));
  }
  // Final topology only. The existing Pilot aliases stay in place until explicit cutover.
  for (const [name, profile] of Object.entries(inventory)) {
    const domain = name === "production" ? "pizzaos.app" : name + ".pizzaos.app";
    requireBinding(profile.hosts.landing === (name === "production" ? "www." : "") + domain &&
      ["admin", "client", "api", "rider"].every(key => profile.hosts[key] === key + "." + domain));
  }
  const live = target === "production";
  const profile = inventory[target];
  const origin = key => "https://" + profile.hosts[key];
  const expected = {
    target, sha, profile, environment: live ? "production" : "test",
    stripeMode: live ? "live" : "test", notifications: live ? "live" : "disabled",
    cookieDomain: null, serviceOrigin: origin("api"), cmsOrigin: origin("admin"),
    registrationOrigin: live ? "https://" + production.hosts.admin : null,
    demoAdminOrigin: "https://" + sandbox.hosts.admin,
    demoClientOrigin: "https://" + sandbox.hosts.client
  };
  requireBinding(isDeepStrictEqual(observed, expected));
  return { target, sha, enabled: false };
}
