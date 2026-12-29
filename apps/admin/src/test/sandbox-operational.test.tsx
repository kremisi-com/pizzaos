import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PrivateInvitation } from "@pizzaos/ui";
import { NextRequest } from "next/server";
import { PlatformEnvironment } from "../features/restaurant-onboarding/platform-environment";
import { SandboxInvite } from "../features/restaurant-onboarding/sandbox-invite";
import { getOperationalIdentity } from "../composition/operational-access";
import { middleware } from "../../middleware";

afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
const admin = "https://admin.sandbox.pizzaos.app";
const rider = "https://rider.sandbox.pizzaos.app";
const token = "a".repeat(43) + "." + "b".repeat(43);

it("verifica la sede operativa anche per il rider e blocca demo, registrazione e host non configurati", async () => {
  vi.stubEnv("PIZZAOS_RELEASE_TARGET", "sandbox");
  vi.stubEnv("PIZZAOS_ENVIRONMENT", "test");
  vi.stubEnv("PIZZAOS_SANDBOX_MODE", "operational");
  vi.stubEnv("PIZZAOS_APP_ORIGIN", admin);
  vi.stubEnv("PIZZAOS_RIDER_ORIGIN", rider);
  vi.stubEnv("PIZZAOS_SERVICE_URL", "https://api.sandbox.pizzaos.app");
  vi.stubEnv("PIZZAOS_PROXY_SECRET", "s".repeat(32));
  const read = vi.fn().mockResolvedValueOnce(Response.json(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ actor: { id: "1", email: "rider@example.com" }, storeIds: ["store"] }));
  vi.stubGlobal("fetch", read);
  expect(await getOperationalIdentity("admin", "", admin)).toEqual({ access: "anonymous" });
  expect(await getOperationalIdentity("rider", "session=1", rider)).toMatchObject({ access: "allowed" });
  const visit = (origin: string, route: string) => middleware(new NextRequest(origin + route, { headers: { host: new URL(origin).host } }));
  for (const origin of [admin, rider]) {
    expect((await visit(origin, "/invito")).headers.get("referrer-policy")).toBe("no-referrer");
    for (const route of ["/poc", "/registrazione", "/oauth/mcp", "/rider-push.js"]) expect((await visit(origin, route)).status).toBe(404);
  }
  expect((await visit("https://admin.pilot.pizzaos.app", "/invito")).status).toBe(404);
  vi.stubEnv("PIZZAOS_ORDERING_DOMAIN", "pizzaos.app");
  expect((await visit(admin, "/invito")).status).toBe(404);
});

it("mantiene la bozza e la chiave dopo una risposta persa, scarta il link quando cambia la bozza", async () => {
  const url = rider + "/invito#token=" + token;
  const call = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(Response.json({ url }));
  vi.stubGlobal("fetch", call);
  render(<SandboxInvite />);
  fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Mario" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "rider@example.com" } });
  fireEvent.change(screen.getByLabelText("Area"), { target: { value: "rider" } });
  fireEvent.click(screen.getByText("Crea invito"));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByText("Crea invito"));
  await screen.findByDisplayValue(url);
  expect(call.mock.calls[0][1].body).toBe(call.mock.calls[1][1].body);
  expect(JSON.parse(call.mock.calls[1][1].body)).toEqual({ name: "Mario", surface: "rider", email: "rider@example.com", requestId: expect.any(String) });
  fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Luca" } });
  expect(screen.queryByDisplayValue(url)).toBeNull();
});

it("dal Pilot rifiuta una destinazione diversa da admin Sandbox anche quando la demo è attiva", async () => {
  const call = vi.fn().mockResolvedValueOnce(Response.json({ url: rider + "/invito#token=" + token }));
  vi.stubGlobal("fetch", call);
  render(<PlatformEnvironment target="pilot" operational sandboxAvailable />);
  fireEvent.click(screen.getByText("Sandbox"));
  await screen.findByRole("alert");
  expect(call.mock.calls[0][0]).toBe("/api/pilot/v1/pilot/sandbox-access");
  expect(document.querySelector("a")).toBeNull();
});

it("rimuove il frammento, richiede la maggiore età e non reinvia automaticamente il segreto", async () => {
  const call = vi.fn().mockRejectedValueOnce(new Error());
  vi.stubGlobal("fetch", call);
  history.replaceState(null, "", "/invito#token=abc.xyz");
  render(<PrivateInvitation endpoint="/api/pilot/auth/sandbox-redeem" requireAdult />);
  expect(location.hash).toBe("");
  fireEvent.click(screen.getByText("Entra"));
  expect(call).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByText("Entra"));
  await screen.findByRole("alert");
  expect(call).toHaveBeenCalledTimes(1);
  expect(JSON.parse(call.mock.calls[0][1].body)).toEqual({ token: "abc.xyz", adult: true });
  expect(screen.getByText("Controlla la sessione").getAttribute("href")).toBe("/");
});

it("rinnova la chiave al clic successivo solo dopo un conflitto definitivo", async () => {
  const call = vi.fn().mockResolvedValueOnce(Response.json({ code: "revision_conflict" }, { status: 409 }))
    .mockRejectedValueOnce(new Error());
  vi.stubGlobal("fetch", call);
  render(<PlatformEnvironment target="pilot" operational />);
  fireEvent.click(screen.getByText("Sandbox"));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByText("Sandbox"));
  await screen.findByRole("alert");
  expect(call.mock.calls[0][1].body).not.toBe(call.mock.calls[1][1].body);
});
