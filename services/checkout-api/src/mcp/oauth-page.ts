import type { CustomerScope } from "./customer/permissions";
import { createHash } from "node:crypto";
import { BRAND_ASSETS, getThemeStyleVariables } from "@pizzaos/brand";

const theme = getThemeStyleVariables("admin");
const css = `
@font-face {
  font-family: Poppins;
  src: url("/fonts/poppins-400.ttf") format("truetype");
  font-weight: 400;
  font-display: swap;
}
@font-face {
  font-family: Poppins;
  src: url("/fonts/poppins-600.ttf") format("truetype");
  font-weight: 600;
  font-display: swap;
}
@font-face {
  font-family: Poppins;
  src: url("/fonts/poppins-800.ttf") format("truetype");
  font-weight: 800;
  font-display: swap;
}
:root {
  ${Object.entries(theme).map(([name, value]) => `${name}: ${value};`).join("\n  ")}
  color-scheme: light;
  font-family: var(--pizzaos-font-family);
  color: var(--pizzaos-color-foreground);
  background-color: var(--pizzaos-color-background);
}
*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: clamp(16px, 5vw, 48px);
  background: radial-gradient(ellipse at 50% 0%, var(--pizzaos-color-surface-muted), transparent 70%);
}
main {
  width: min(100%, 36rem);
  overflow: hidden;
  border: 1px solid var(--pizzaos-color-border);
  border-radius: var(--pizzaos-radius-card);
  background: var(--pizzaos-color-background-accent);
  box-shadow: var(--pizzaos-elevation-card);
}
header {
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  min-height: 88px;
  padding: 20px clamp(20px, 6vw, 40px);
  background: var(--pizzaos-brand-navy);
}
header::after {
  position: absolute;
  z-index: -1;
  inset: 0 0 0 35%;
  content: "";
  background: var(--pizzaos-brand-pattern) right center / 210px repeat;
  mask-image: linear-gradient(to right, transparent, black);
  opacity: .14;
}
header img { display: block; width: min(9rem, 100%); height: auto; }
.content { padding: clamp(20px, 6vw, 40px); }
h1 {
  margin: 0;
  font-size: clamp(1.5rem, 4.5vw, 2rem);
  font-weight: var(--pizzaos-font-weight-heading);
  line-height: 1.2;
  text-wrap: balance;
  overflow-wrap: anywhere;
}
p {
  max-width: 42ch;
  margin: 14px 0 0;
  color: var(--pizzaos-color-foreground-muted);
  font-size: 1rem;
  line-height: 1.65;
}
form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 28px;
  padding-top: 24px;
  border-top: 1px solid var(--pizzaos-color-border);
}
.store { grid-column: 1 / -1; display: grid; gap: 8px; }
.editorial {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: 1.5rem minmax(0, 1fr);
  align-items: start;
  gap: 12px;
  padding: 16px;
  margin-bottom: 8px;
  border: 1px solid var(--pizzaos-color-border);
  border-radius: var(--pizzaos-radius-control);
  background: var(--pizzaos-color-background);
  line-height: 1.5;
  cursor: pointer;
}
.editorial input {
  width: 100%;
  height: 1.5rem;
  margin: 0;
  accent-color: var(--pizzaos-color-primary);
  cursor: pointer;
}
.editorial:hover, .editorial:has(:checked) { border-color: var(--pizzaos-color-primary); }
.editorial:has(:focus-visible) { outline: 2px solid var(--pizzaos-color-focus); outline-offset: 3px; }
select {
  min-height: 48px;
  padding: 10px 12px;
  font: inherit;
  color: inherit;
  background: var(--pizzaos-color-background-accent);
  border: 1px solid var(--pizzaos-color-border);
  border-radius: var(--pizzaos-radius-control);
}
button {
  min-height: 48px;
  padding: 10px 16px;
  border: 1px solid var(--pizzaos-color-border);
  border-radius: var(--pizzaos-radius-control);
  background: var(--pizzaos-color-background-accent);
  color: inherit;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
button:hover { background: var(--pizzaos-color-background); }
button[value="allow"] {
  border-color: transparent;
  background: var(--pizzaos-color-primary);
  color: var(--pizzaos-color-primary-foreground);
}
button[value="allow"]:hover { background: var(--pizzaos-color-primary-hover); }
button:focus-visible { outline: 2px solid var(--pizzaos-color-focus); outline-offset: 3px; }
@media (max-width: 24rem) {
  form { grid-template-columns: 1fr; }
}
`;

const styleHash = createHash("sha256").update(css).digest("base64");
export const oauthPageContentSources = `style-src 'sha256-${styleHash}'; img-src data:; font-src 'self'`;

function renderPage(title: string, content: string): string {
  return `<!doctype html>
<html lang="it">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <link rel="icon" href="${BRAND_ASSETS.icon}">
  <style>${css}</style>
</head>
<body>
  <main aria-labelledby="page-title">
    <header><img src="${BRAND_ASSETS.logo}" alt="PizzaOS"></header>
    <div class="content">
      <h1 id="page-title">${title}</h1>
      ${content}
    </div>
  </main>
</body>
</html>`;
}

export type OAuthClientName = "Codex" | "ChatGPT" | "Claude" | "Muse";

const permissionLabels: Record<CustomerScope, string> = {
  "pizzaos:orders:read": "Consultare i tuoi ordini",
  "pizzaos:cart:prepare": "Preparare carrelli",
  "pizzaos:orders:create": "Inviare ordini",
  "pizzaos:orders:update": "Aggiungere prodotti",
  "pizzaos:orders:cancel": "Annullare ordini",
};

const htmlEntities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => htmlEntities[character]);

export function renderOAuthConsentPage(clientName: OAuthClientName, stores?: { id: string; name: string }[], customer = false, editorial = false, requested?: CustomerScope[]): string {
  const selector = stores ? `<label class="store" for="storeId">Sede
    <select id="storeId" name="storeId" required>
      <option value=""></option>
      ${stores.map(store => `<option value="${escapeHtml(store.id)}">${escapeHtml(store.name)}</option>`).join("")}
    </select>
  </label>` : "";
  const policy = stores ? `<p>ChatGPT potrà usare PizzaOS per la sede scelta anche dopo l’uscita da Admin.
    Il collegamento scade dopo 7 giorni senza rinnovi e al massimo dopo 30 giorni.
    Puoi revocarlo da <a href="/oauth/mcp/connections" target="_blank" rel="noopener">Collegamenti ChatGPT</a>.</p>` : "";
  return renderPage(`Collega ${clientName} a PizzaOS`, `
    <p>${requested ? "Scegli cosa può fare Muse. Ogni acquisto richiede la tua conferma." : customer ? "Consenti a ChatGPT di preparare carrelli per il tuo account PizzaOS." : `Consenti a ${clientName} di usare le funzioni PizzaOS del pilota test con i tuoi permessi correnti.`}</p>
    ${policy}
    <form method="post">
      ${selector}
      ${requested?.map(scope => `<label class="editorial"><input type="checkbox" name="permission" value="${scope}"${scope === "pizzaos:orders:read" ? " checked" : ""}><span>${permissionLabels[scope]}</span></label>`).join("") ?? ""}
      ${editorial ? '<label class="editorial"><input type="checkbox" name="editorial" value="allow"><span>Consenti a Codex di leggere, modificare e pubblicare i contenuti della landing, inclusi i piani e le immagini.</span></label>' : ""}
      <button type="submit" name="decision" value="allow">Consenti</button>
      <button type="submit" name="decision" value="deny"${stores ? " formnovalidate" : ""}>Annulla</button>
    </form>`);
}

export function renderOAuthConnectionsPage(connections: { id: string; name: string }[]): string {
  return renderPage("Collegamenti ChatGPT", connections.length
    ? connections.map(connection => `<form method="post">
        <p>${escapeHtml(connection.name)}</p>
        <button type="submit" name="grantId" value="${escapeHtml(connection.id)}">Scollega</button>
      </form>`).join("")
    : "<p>Nessun collegamento attivo.</p>");
}

export function renderOAuthErrorPage(reason: "invalid" | "expired"): string {
  const message = reason === "expired" ? "La richiesta di collegamento è scaduta." : "Richiesta di collegamento non valida o scaduta.";
  return renderPage(message, "");
}
