import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DemoTransfer } from "../features/restaurant-onboarding/demo-transfer";

afterEach(() => { cleanup(); sessionStorage.clear(); });

const preview = { status: "preview", revision: "v1", ownerEmail: "owner@example.test", address: "Via Roma",
  existing: null, products: 4, promotions: [] };

it("requires a fresh preview and recovers after a lost response and remount", async () => {
  const transferDemo = vi.fn().mockResolvedValueOnce(preview).mockResolvedValueOnce(preview)
    .mockRejectedValueOnce(Error()).mockResolvedValueOnce({ status: "created", name: "Test", storeId: "new" });
  const refresh = vi.fn();
  const panel = <DemoTransfer id="demo" linked={false} api={{ transferDemo }} actorId="admin" disabled={false}
    refresh={refresh} />;
  const first = render(panel);
  fireEvent.click(screen.getByText("Trasferisci in produzione"));
  fireEvent.click(screen.getByText("Anteprima"));
  await screen.findByText("Titolare verificato");
  fireEvent.click(screen.getByLabelText("Foto"));
  expect(screen.queryByText("Conferma trasferimento")).toBeNull();
  fireEvent.click(screen.getByText("Anteprima"));
  fireEvent.click(await screen.findByLabelText("Titolare verificato"));
  fireEvent.click(screen.getByText("Conferma trasferimento"));
  await screen.findByRole("alert");
  first.unmount();
  render(panel);
  fireEvent.click(await screen.findByText("Verifica esito"));
  await screen.findByText(/Sede creata con ordini sospesi/);
  expect(transferDemo.mock.calls[3][1]).toEqual({ mode: "status", requestId: transferDemo.mock.calls[2][1].requestId });
  expect(refresh).toHaveBeenCalledOnce();
});

it("discards a late preview when the operator changes", async () => {
  let resolve!: (value: typeof preview) => void;
  const deferred = new Promise<typeof preview>(done => { resolve = done; });
  const transferDemo = vi.fn().mockReturnValue(deferred);
  const panel = (actorId: string) => <DemoTransfer id="demo" linked={false} api={{ transferDemo }} actorId={actorId}
    disabled={false} refresh={vi.fn()} />;
  const view = render(panel("a"));
  fireEvent.click(screen.getByText("Trasferisci in produzione"));
  fireEvent.click(screen.getByText("Anteprima"));
  view.rerender(panel("b"));
  resolve(preview);
  await deferred;
  expect(screen.queryByText("Titolare verificato")).toBeNull();
});
