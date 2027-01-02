import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PrivacyDocument } from "../../app/privacy/privacy-document";

let loaded: () => void;
vi.mock("next/script", () => ({
  default: ({ onReady }: { onReady: () => void }) => {
    loaded = onReady;
    return null;
  },
}));

let root: Root;
let host: HTMLDivElement;
let link: HTMLAnchorElement;
const opened = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<PrivacyDocument />));
  link = host.querySelector("a")!;
  link.addEventListener("click", opened);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  opened.mockClear();
});

it("non esce da /privacy se il widget è bloccato o non ha completato il caricamento", () => {
  vi.runAllTimers();
  expect(opened).not.toHaveBeenCalled();
  act(loaded);
  vi.runAllTimers();
  expect(opened).toHaveBeenCalledTimes(1);
  expect(opened.mock.calls[0][0].defaultPrevented).toBe(true);
});

it("non riapre il documento dopo un clic manuale", () => {
  act(loaded);
  link.addEventListener("click", event => event.preventDefault());
  link.click();
  vi.runAllTimers();
  expect(opened).toHaveBeenCalledTimes(1);
});
