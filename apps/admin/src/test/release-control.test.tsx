import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReleaseApi, ReleaseReport } from "@pizzaos/domain";
import Releases from "../features/release-control";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});
const sha = "a".repeat(40);
const data: ReleaseReport = {
  checked: new Date().toISOString(),
  pilot: "b".repeat(40),
  enabled: true,
  entries: [],
  warnings: [],
  incidents: [],
  targets: { sandbox: { sha, copy: true, access: true }, production: { sha, copy: true, access: null } },
  versions: [
    {
      version: 44,
      title: "Aggiornamento",
      components: ["API"],
      sha: "b".repeat(40),
      run: "44",
      eligible: true,
      date: new Date().toISOString(),
      deployments: {}
    }
  ]
};
function api() {
  return { read: vi.fn<ReleaseApi["read"]>().mockResolvedValue(data), request: vi.fn<ReleaseApi["request"]>() };
}
it.each([
  [undefined, "Solo ricezione privata", "sola API privata"],
  ["false", "Solo ricezione privata", "sola API privata"],
  ["true", "Piattaforma pubblica", "piattaforma pubblica"]
])("mostra il profilo di Produzione con disponibilità %s", async (flag, label, scope) => {
  vi.stubEnv("NEXT_PUBLIC_PIZZAOS_PRODUCTION_AVAILABLE", flag);
  const service = api();
  render(<Releases api={service} />);
  const heading = await screen.findByRole("heading", { name: "Produzione" });
  expect(heading.closest("section")?.textContent).toContain(label);
  fireEvent.click(screen.getByText("Aggiorna Produzione"));
  const name = `Confermo l’aggiornamento della ${scope} di Produzione alla versione v44.`;
  expect(screen.getByRole("checkbox", { name })).toBeTruthy();
  expect(screen.getByText("Pubblica in Produzione").hasAttribute("disabled")).toBe(true);
  expect(service.request).not.toHaveBeenCalled();
});
it("richiede una conferma distinta in Produzione e blocca il doppio invio", async () => {
  const service = api();
  service.request.mockImplementation(() => new Promise(() => {}));
  render(<Releases api={service} />);
  fireEvent.click(await screen.findByText("Aggiorna Produzione"));
  const button = screen.getByText("Pubblica in Produzione");
  expect(button.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(button);
  fireEvent.click(button);
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(service.request.mock.calls[0][0]).toMatchObject({
    expectedSha: sha,
    target: "production",
    confirmProduction: true
  });
});
it("non aggiorna tacitamente la versione attesa di una bozza", async () => {
  const service = api();
  render(<Releases api={service} />);
  fireEvent.click(await screen.findByText("Aggiorna Sandbox"));
  service.read.mockResolvedValue({
    ...data,
    targets: { ...data.targets, sandbox: { ...data.targets.sandbox, sha: "c".repeat(40) } }
  });
  fireEvent.click(screen.getByText("Aggiorna dati"));
  await screen.findByText(/La versione è cambiata/);
  expect(screen.getByText("Pubblica in Sandbox").hasAttribute("disabled")).toBe(true);
});
it("recupera il tentativo salvato dopo una risposta persa", async () => {
  const service = api();
  service.request.mockImplementation(async (input) => {
    service.read.mockResolvedValue({
      ...data,
      entries: [{ ...input, created: data.checked, actor: "tester", sourceAttempt: 1, status: "pending" }]
    });
    throw Error();
  });
  render(<Releases api={service} />);
  fireEvent.click(await screen.findByText("Aggiorna Sandbox"));
  fireEvent.click(screen.getByText("Pubblica in Sandbox"));
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("trovata"));
  expect(service.request).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Aggiorna Sandbox").hasAttribute("disabled")).toBe(true);
});
it("scarta la lettura della vecchia sessione", async () => {
  const first = api(),
    second = api();
  let resolve: (d: ReleaseReport) => void = () => {};
  first.read.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      })
  );
  const view = render(<Releases api={first} />);
  view.rerender(<Releases api={second} />);
  await screen.findByText("Aggiorna Sandbox");
  resolve({ ...data, warnings: ["Obsoleto"] });
  await Promise.resolve();
  expect(screen.queryByText("Obsoleto")).toBeNull();
});
