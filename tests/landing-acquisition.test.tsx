import { cleanupDom, domFireEvent, domScreen, domWaitFor, renderDom } from "@pizzaos/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoRequestModal } from "../apps/landing/src/features/home/components/demo-request-modal";
import { LandingShell } from "../apps/landing/src/features/home/components/landing-shell";
import { readLandingAttribution, trackDemoAcquisition } from "../apps/landing/src/features/home/acquisition-analytics";
import { createGoogleTagInitScript, googleTagId } from "../apps/landing/app/google-tag";

const analytics = window as Window & {
  gtag?: ReturnType<typeof vi.fn>;
  dataLayer?: IArguments[];
  pizzaosAcquisitionQueue?: unknown[];
};
const attribution = { utm_source: "roma.pizzaos.app", utm_medium: "referral", utm_campaign: "powered_by", utm_content: "client_footer" };

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined }));
  history.replaceState(null, "", `/?${new URLSearchParams(attribution)}`);
  analytics.gtag = vi.fn();
});
afterEach(() => {
  cleanupDom();
  vi.unstubAllGlobals();
  delete analytics.gtag;
  delete analytics.dataLayer;
  delete analytics.pizzaosAcquisitionQueue;
  history.replaceState(null, "", "/");
});

describe("acquisizione landing", () => {
  it("esclude dati personali e parametri estranei dal payload degli eventi", () => {
    expect(readLandingAttribution("?utm_source=roma.pizzaos.app&utm_medium=referral&utm_campaign=user%40example.test&email=private&pass=secret")).toEqual({ utm_source: "roma.pizzaos.app", utm_medium: "referral" });
    expect(readLandingAttribution("?utm_source=" + "a".repeat(254))).toEqual({});
    trackDemoAcquisition("demo_form_open", "demo-access");
    expect(analytics.gtag).toHaveBeenCalledWith("event", "demo_form_open", { ...attribution, request_intent: "demo-access", send_to: googleTagId });
  });

  it("conserva gli eventi prima del bootstrap e li riproduce dopo config una sola volta", () => {
    delete analytics.gtag;
    trackDemoAcquisition("demo_form_open", "demo-access");
    trackDemoAcquisition("generate_lead", "free-trial");
    expect(analytics.pizzaosAcquisitionQueue).toHaveLength(2);
    // Execute the same inline bootstrap that Next renders, without external requests.
    window.eval(createGoogleTagInitScript(googleTagId));
    const commands = analytics.dataLayer!.map(command => Array.from(command));
    expect(commands.map(command => command[0])).toEqual(["js", "config", "event", "event"]);
    expect(commands[2]).toEqual(["event", "demo_form_open", { ...attribution, request_intent: "demo-access", send_to: googleTagId }]);
    expect(analytics.pizzaosAcquisitionQueue).toEqual([]);
  });

  it("registra una apertura per ogni ingresso nel modulo dalla landing", () => {
    const { container } = renderDom(<LandingShell />);
    const button = container.querySelector("#navbar-cta-btn")!;
    domFireEvent.click(button);
    expect(domScreen.getByRole("dialog")).toBeTruthy();
    expect(analytics.gtag).toHaveBeenCalledTimes(1);
    expect(analytics.gtag).toHaveBeenCalledWith("event", "demo_form_open", { ...attribution, request_intent: "demo-access", send_to: googleTagId });
    domFireEvent.click(domScreen.getByRole("button", { name: "Chiudi", exact: true }));
    domFireEvent.click(button);
    expect(analytics.gtag).toHaveBeenCalledTimes(2);
  });

  it("conta solo invii riusciti, mantiene la sede e impedisce invii doppi", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetcher);
    renderDom(<DemoRequestModal isOpen onClose={() => undefined} requestIntent="free-trial" />);
    const submit = domScreen.getByRole("button", { name: /Apri la Demo/ });
    domFireEvent.click(submit);
    expect(fetcher).not.toHaveBeenCalled();
    expect(analytics.gtag).not.toHaveBeenCalled();
    for (const [id, value] of [["demo-name", "Mario"], ["demo-email", "mario@example.test"], ["demo-pizzeria", "Pizzeria Test"]]) {
      domFireEvent.change(document.getElementById(id!)!, { target: { value } });
    }
    domFireEvent.click(domScreen.getByRole("checkbox"));
    domFireEvent.click(submit);
    await domWaitFor(() => expect(domScreen.getByRole("alert")).toBeTruthy());
    expect(analytics.gtag).not.toHaveBeenCalled();
    domFireEvent.click(submit);
    domFireEvent.submit(submit.closest("form")!);
    await domWaitFor(() => expect(domScreen.getByRole("heading", { name: "Dati inviati!" })).toBeTruthy());
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(analytics.gtag).toHaveBeenCalledTimes(1);
    expect(analytics.gtag).toHaveBeenCalledWith("event", "generate_lead", { ...attribution, request_intent: "free-trial", send_to: googleTagId });
    expect(JSON.stringify(analytics.gtag!.mock.calls)).not.toContain("mario@example.test");
  });

  it("un errore Analytics non blocca il flusso del modulo", () => {
    analytics.gtag = vi.fn(() => { throw new Error("blocked"); });
    expect(() => trackDemoAcquisition("generate_lead", "demo-access")).not.toThrow();
  });
});
