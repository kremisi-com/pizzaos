import type { AgreementPage, AgreementReceipt } from "@pizzaos/domain";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AgreementsPanel, AgreementPrompt, AgreementUpdates } from "../features/restaurant-onboarding/agreements";

afterEach(cleanup);
const document = { html: "<html>Documento</html>", digest: "digest" };
const page: AgreementPage = {
  fullName: "Ada Rossi", restaurant: "Sede A", email: "owner@example.test", expected: "revision",
  current: { version: "version", documents: { condizioni: document, trattamento: document, privacy: document } },
  summary: { canSign: true, version: null, announcedAt: null, effectiveAt: null, receipt: null, reviewRequired: false },
  history: []
};
const receipt: AgreementReceipt = {
  id: "proof", restaurant: page.restaurant, email: page.email, capacity: "representative",
  fullName: page.fullName, acceptedAt: "2026-12-01T10:00:00Z", checkedAt: null
};
const accepted = { ...page, summary: { ...page.summary, receipt } };
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Conferma gli accordi" }));
async function fill() {
  const role = await screen.findByRole("combobox");
  expect(screen.getAllByRole("checkbox")).toHaveLength(3);
  fireEvent.change(role, { target: { value: "representative" } });
  for (const box of screen.getAllByRole("checkbox")) {
    expect((box as HTMLInputElement).checked).toBe(false);
    fireEvent.click(box);
  }
  submit();
}

it("richiede tre scelte esplicite e rilegge una risposta persa senza un secondo invio", async () => {
  const read = vi.fn().mockResolvedValueOnce(page).mockRejectedValueOnce(new Error("Risposta persa")).mockResolvedValueOnce(accepted);
  render(<AgreementsPanel storeId="a" read={read} refresh={vi.fn()} />);
  await screen.findByRole("combobox");
  submit();
  expect(read).toHaveBeenCalledTimes(1);
  await fill();
  expect(await screen.findByText(/Condizioni e accordo sul trattamento accettati/)).toBeTruthy();
  expect(read).toHaveBeenNthCalledWith(2, "a", expect.any(AbortSignal), {
    expected: "revision", capacity: "representative", conditions: true, processing: true, privacyRead: true
  });
  expect(read).toHaveBeenCalledTimes(3);
  expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
});

it("mantiene le spunte dopo un errore e le azzera se cambia la versione", async () => {
  const read = vi.fn().mockResolvedValueOnce(page).mockRejectedValueOnce(new Error("Connessione"))
    .mockRejectedValueOnce(new Error("Rete")).mockResolvedValueOnce({ ...page, expected: "cambiata" });
  render(<AgreementsPanel storeId="a" read={read} refresh={vi.fn()} />);
  await fill();
  const reload = await screen.findByRole("button", { name: "Rileggi gli accordi" });
  expect(screen.getAllByRole("checkbox").every(box => (box as HTMLInputElement).checked)).toBe(true);
  submit();
  expect(read).toHaveBeenCalledTimes(3);
  await act(async () => { fireEvent.click(reload); });
  expect(screen.getAllByRole("checkbox").every(box => !(box as HTMLInputElement).checked)).toBe(true);
});

it("isola le risposte tardive al cambio di sede e lascia il SuperAdmin in lettura", async () => {
  let finish: (value: AgreementPage) => void = () => {};
  const read = vi.fn().mockResolvedValueOnce(page).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ ...page, restaurant: "Sede B", summary: { ...page.summary, canSign: false } });
  const refresh = vi.fn();
  const view = render(<AgreementsPanel key="a" storeId="a" read={read} refresh={refresh} />);
  await fill();
  view.rerender(<AgreementsPanel key="b" storeId="b" read={read} refresh={refresh} />);
  await screen.findByText("Sede B");
  await act(async () => finish(accepted));
  expect(screen.queryByText("Sede A")).toBeNull();
  expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  expect(refresh).not.toHaveBeenCalled();
});

it("richiede una rilettura se scade anche la versione successiva", async () => {
  const prior = { version: "prima", effectiveAt: "2026-12-01T10:00:00Z", acceptedAt: null };
  const summary = { ...page.summary, version: page.current.version, reviewRequired: true, missedDeadlines: [prior],
    announcedAt: "2026-12-01T10:00:00Z", effectiveAt: "2026-12-31T10:00:00Z" };
  const read = vi.fn().mockResolvedValue({ ...page, summary });
  const refresh = vi.fn();
  const view = render(<AgreementsPanel storeId="a" read={read} refresh={refresh} overview={summary} />);
  await screen.findByRole("combobox");
  expect(screen.queryByText("Rileggi gli accordi")).toBeNull();
  expect(screen.getByText(/prima della decorrenza/)).toBeTruthy();
  view.rerender(<AgreementsPanel storeId="a" read={read} refresh={refresh}
    overview={{ ...summary, missedDeadlines: [prior, { ...prior, version: summary.version }] }} />);
  expect(screen.getByRole("button", { name: "Rileggi gli accordi" })).toBeTruthy();
  expect(screen.queryByText(/prima della decorrenza/)).toBeNull();
});

it("presenta il preavviso con scadenza e richiede il confronto prima di comunicarlo", async () => {
  const next = { previous: "prima", candidate: "seconda" };
  const action = vi.fn().mockResolvedValueOnce(next).mockResolvedValueOnce({ ...next, previous: "seconda" });
  render(<><AgreementPrompt href="/operazioni/accordi" summary={{ ...page.summary,
    announcedAt: "2026-12-01T10:00:00Z", effectiveAt: "2026-12-31T10:00:00Z" }} />
    <AgreementUpdates action={action} refresh={vi.fn()} /></>);
  expect(screen.getByText(/nuova accettazione esplicita/)).toBeTruthy();
  fireEvent.click(screen.getByText(/Versioni degli accordi/));
  fireEvent.click(screen.getByText("Controlla i documenti"));
  fireEvent.click(await screen.findByText("Comunica le modifiche sostanziali"));
  expect(await screen.findByText("Edizione già registrata.")).toBeTruthy();
  expect(action).toHaveBeenLastCalledWith(expect.any(AbortSignal), next);
});
