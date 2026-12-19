import { cleanupDom as cleanup, domFireEvent as fireEvent, renderDom as render, domScreen as screen, domWaitFor as waitFor } from "@pizzaos/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SignInScreen } from "../features/identity/components/sign-in-screen";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.history.replaceState({}, "", "/"); });

describe("customer sign-in", () => {
  it("shows both public notices only for the verified store before sign-in", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    const renderStore = (id: string) => <SignInScreen store={{ id, name: "La Pizza Speciale" }} returnTo="/ordina" />;
    const view = render(renderStore("verifica-online"));
    for (const [name, path] of [["Privacy Policy PizzaOS", "/privacy/pizzaos.pdf"], ["Privacy La Pizza Speciale", "/privacy/la-pizza-speciale.pdf"]]) {
      const link = screen.getByRole("link", { name });
      expect(link.getAttribute("href")).toBe(path);
      expect(link.getAttribute("rel")).toContain("noreferrer");
      expect(link.getAttribute("target")).toBe("_blank");
    }
    view.rerender(renderStore("altra-sede"));
    expect(screen.queryByRole("link", { name: "Privacy La Pizza Speciale" })).toBeNull();
    expect(screen.getByRole("link", { name: "Privacy Policy PizzaOS" })).toBeTruthy();
  });

  it("requires an explicit, reversible adult declaration for both providers", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ csrfToken: "local-test-csrf", enabled: true })));
    render(<SignInScreen returnTo="/ordina" />);
    const adult = screen.getByRole<HTMLInputElement>("checkbox", { name: "Dichiaro di avere almeno 18 anni" });
    const buttons = ["Continua con Google", "Inviami un link di accesso"].map(name => screen.getByRole<HTMLButtonElement>("button", { name }));
    fireEvent.change(screen.getByLabelText("La tua email"), { target: { value: "cliente@example.test" } });
    await waitFor(() => {
      for (const button of buttons) expect(new FormData(button.form!).get("csrfToken")).toBe("local-test-csrf");
    });
    expect(adult.checked).toBe(false);
    for (const button of buttons) expect(button.disabled).toBe(true);
    fireEvent.click(adult);
    for (const button of buttons) {
      expect(button.disabled).toBe(false);
      expect(new FormData(button.form!).getAll("adult")).toEqual(["1"]);
    }
    fireEvent.click(adult);
    for (const button of buttons) {
      expect(button.disabled).toBe(true);
      expect(new FormData(button.form!).getAll("adult")).not.toContain("1");
    }
    fireEvent.change(screen.getByLabelText("La tua email"), { target: { value: "poc@pizzaos.app" } });
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Entra nella demo" }).disabled).toBe(false));
  });

  for (const query of ["?verifica=1", "?provider=nodemailer&type=email", "?verifica=1?provider=nodemailer&type=email"]) {
    it(`shows the sent-email notice for ${query}`, async () => {
      window.history.replaceState({}, "", `/accesso${query}`);
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ csrfToken: "local-test-csrf", enabled: false })));
      render(<SignInScreen returnTo="/ordina" />);
      expect(await screen.findByRole("heading", { name: "Controlla la tua email" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Inviami un link di accesso" })).toBeNull();
      expect(screen.queryByRole("checkbox", { name: "Dichiaro di avere almeno 18 anni" })).toBeNull();
    });
  }
});
