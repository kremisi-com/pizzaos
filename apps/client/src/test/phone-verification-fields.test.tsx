import { act } from "react";
import { cleanupDom as cleanup, domFireEvent as fireEvent, renderDom as render, domScreen as screen, domWaitFor as waitFor } from "@pizzaos/testing";
import type { PhoneVerification, PhoneVerificationApi } from "@pizzaos/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PhoneVerificationFields } from "../features/identity/components/phone-verification-fields";

const phone = "+393332222222";
const expectedPhone = "+393331111111";
const pending: PhoneVerification = {
  id: "challenge-one", phone, expectedPhone, channel: "whatsapp", status: "pending",
  expiresAt: "2026-12-11T12:10:00.000Z", resendAt: "2026-12-11T12:01:00.000Z",
};
const approved: PhoneVerification = { ...pending, status: "approved" };

function fixture() {
  const api = {
    start: vi.fn<PhoneVerificationApi["start"]>().mockResolvedValue(pending),
    get: vi.fn<PhoneVerificationApi["get"]>().mockResolvedValue(pending),
    check: vi.fn<PhoneVerificationApi["check"]>().mockResolvedValue(approved),
  };
  const onVerified = vi.fn<(verification: PhoneVerification) => void>();
  return { api, onVerified };
}

function codeInput() {
  const input = document.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]');
  if (!input) throw new Error("Il campo codice deve supportare autocomplete one-time-code");
  return input;
}

async function request() {
  fireEvent.click(screen.getAllByRole("button")[0]!);
  await waitFor(() => expect(codeInput().isConnected).toBe(true));
}

function check(code = "123456") {
  fireEvent.change(codeInput(), { target: { value: code } });
  const buttons = screen.getAllByRole("button");
  fireEvent.click(buttons[buttons.length - 1]!);
}

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("phone verification fields public UI contract", () => {
  it("requires an explicit SMS click and preserves the WhatsApp cooldown", async () => {
    const { api, onVerified } = fixture();
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-11T12:00:00Z"));
      render(<PhoneVerificationFields api={api} phone={phone} expectedPhone={expectedPhone} onVerified={onVerified} />);
      const send = () => screen.getAllByRole("button")[0]!;
      expect(send().textContent).toContain("WhatsApp");
      await act(async () => { fireEvent.click(send()); });
      fireEvent.click(screen.getAllByRole("button")[1]!);
      expect(send().textContent).toContain("SMS");
      act(() => vi.advanceTimersByTime(59_000));
      expect(send().hasAttribute("disabled")).toBe(true);
      act(() => vi.advanceTimersByTime(1_000));
      expect(send().hasAttribute("disabled")).toBe(false);
      expect(api.start).toHaveBeenCalledTimes(1);
      api.start.mockResolvedValueOnce({ ...pending, id: "two", channel: "sms" });
      await act(async () => { fireEvent.click(send()); });
      expect(api.start).toHaveBeenLastCalledWith(expect.objectContaining({ phone, expectedPhone, channel: "sms" }));
      expect(api.start.mock.calls[0]![0].requestId).not.toBe(api.start.mock.calls[1]![0].requestId);
      expect(onVerified).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it("offers SMS without sending automatically and hides controls with no channel", async () => {
    const props = { ...fixture(), phone, expectedPhone };
    const { rerender } = render(<PhoneVerificationFields {...props} />);
    fireEvent.click(screen.getAllByRole("button")[1]!);
    expect(screen.getAllByRole("button")[0]!.textContent).toContain("SMS");
    rerender(<PhoneVerificationFields {...props} channels={[]} />);
    expect(document.querySelector("button")).toBeNull();
    rerender(<PhoneVerificationFields {...props} channels={["sms"]} />);
    expect(screen.getAllByRole("button")[0]!.textContent).toContain("SMS");
    expect(props.api.start).not.toHaveBeenCalled();
  });

  it("reuses the lost send request and verifies a delivered uncertain Meta OTP", async () => {
    const props = { ...fixture(), phone, expectedPhone };
    props.api.start.mockRejectedValueOnce(new TypeError("network")).mockResolvedValueOnce({ ...pending, status: "uncertain" });
    render(<PhoneVerificationFields {...props} />);
    await act(async () => { fireEvent.click(screen.getAllByRole("button")[0]!); });
    expect(props.api.start).toHaveBeenCalledTimes(1);
    await request();
    expect(props.api.start.mock.calls[1]).toEqual(props.api.start.mock.calls[0]);
    check();
    await waitFor(() => expect(props.onVerified).toHaveBeenCalledWith(approved));
    expect(props.api.get).not.toHaveBeenCalled();
  });

  it("ignores a late recovery read after unmount", async () => {
    const props = { ...fixture(), phone, expectedPhone };
    let finish!: (value: PhoneVerification) => void;
    props.api.start.mockResolvedValueOnce({ ...pending, status: "uncertain" });
    props.api.get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<PhoneVerificationFields {...props} />);
    await request();
    fireEvent.click(screen.getAllByRole("button").at(-1)!);
    expect(props.api.get).toHaveBeenCalledWith(pending.id);
    cleanup();
    await act(async () => { finish(approved); });
    expect(props.onVerified).not.toHaveBeenCalled();
    expect(props.api.check).not.toHaveBeenCalled();
  });

  it("requests the chosen channel and reports only an approved challenge", async () => {
    const { api, onVerified } = fixture();
    api.start.mockResolvedValue({ ...pending, channel: "whatsapp" });
    api.check.mockResolvedValue({ ...approved, channel: "whatsapp" });
    render(<PhoneVerificationFields api={api} phone={phone} expectedPhone={expectedPhone} channels={["sms", "whatsapp"]} onVerified={onVerified} />);
    await request();
    expect(api.start).toHaveBeenCalledWith(expect.objectContaining({ requestId: expect.any(String), phone, expectedPhone, channel: "whatsapp" }));
    expect(onVerified).not.toHaveBeenCalled();
    check();
    await waitFor(() => expect(onVerified).toHaveBeenCalledWith({ ...approved, channel: "whatsapp" }));
  });

  it("preserves the candidate and allows correction after an invalid code", async () => {
    const { api, onVerified } = fixture();
    api.check.mockRejectedValueOnce(new Error("Codice non valido"));
    render(<PhoneVerificationFields api={api} phone={phone} expectedPhone={expectedPhone} onVerified={onVerified} />);
    await request();
    check("000000");
    await waitFor(() => expect(screen.getByText("Codice non valido").isConnected).toBe(true));
    expect(onVerified).not.toHaveBeenCalled();
    check();
    await waitFor(() => expect(onVerified).toHaveBeenCalledWith(approved));
    expect(api.start).toHaveBeenCalledTimes(1);
  });

  it("discards an approval arriving after the candidate changes", async () => {
    const { api, onVerified } = fixture();
    let resolveCheck: ((verification: PhoneVerification) => void) | undefined;
    api.check.mockImplementationOnce(() => new Promise(resolve => { resolveCheck = resolve; }));
    const { rerender } = render(<PhoneVerificationFields api={api} phone={phone} expectedPhone={expectedPhone} onVerified={onVerified} />);
    await request();
    check();
    await waitFor(() => expect(api.check).toHaveBeenCalledTimes(1));
    rerender(<PhoneVerificationFields api={api} phone="+393333333333" expectedPhone={expectedPhone} onVerified={onVerified} />);
    await act(async () => { resolveCheck?.(approved); });
    expect(onVerified).not.toHaveBeenCalled();
  });

  it("discards a pending send response after the baseline changes", async () => {
    const { api, onVerified } = fixture();
    let resolveStart: ((verification: PhoneVerification) => void) | undefined;
    api.start.mockImplementationOnce(() => new Promise(resolve => { resolveStart = resolve; }));
    const { rerender } = render(<PhoneVerificationFields api={api} phone={phone} expectedPhone={expectedPhone} onVerified={onVerified} />);
    fireEvent.click(screen.getAllByRole("button")[0]!);
    rerender(<PhoneVerificationFields api={api} phone={phone} expectedPhone="+393339999999" onVerified={onVerified} />);
    await act(async () => { resolveStart?.(pending); });
    expect(document.querySelector('input[autocomplete="one-time-code"]')).toBeNull();
    expect(onVerified).not.toHaveBeenCalled();
  });

  it("recovers an uncertain check through GET before another check", async () => {
    const { api, onVerified } = fixture();
    api.check.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    api.get.mockResolvedValue(approved);
    render(<PhoneVerificationFields api={api} phone={phone} expectedPhone={expectedPhone} onVerified={onVerified} />);
    await request();
    check();
    await waitFor(() => expect(api.check).toHaveBeenCalledTimes(1));
    // Recovery may happen immediately or on the explicit retry button.
    if (api.get.mock.calls.length === 0) {
      await waitFor(() => expect(screen.getAllByRole("button").some(button => !button.hasAttribute("disabled"))).toBe(true));
      check();
    }
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(pending.id));
    await waitFor(() => expect(onVerified).toHaveBeenCalledWith(approved));
    expect(api.check).toHaveBeenCalledTimes(1);
  });

  it("never invokes approval for a mismatching server candidate", async () => {
    const { api, onVerified } = fixture();
    api.check.mockResolvedValue({ ...approved, phone: "+393339999999" });
    render(<PhoneVerificationFields api={api} phone={phone} expectedPhone={expectedPhone} onVerified={onVerified} />);
    await request();
    check();
    await waitFor(() => expect(api.check).toHaveBeenCalledTimes(1));
    await act(async () => { await Promise.resolve(); });
    expect(onVerified).not.toHaveBeenCalled();
  });

  it("fits inside the profile form without submitting it", async () => {
    const { api, onVerified } = fixture();
    const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
    render(<form onSubmit={submit}><PhoneVerificationFields api={api} phone={phone} expectedPhone={expectedPhone} onVerified={onVerified} /></form>);
    expect(document.querySelectorAll("form")).toHaveLength(1);
    await request();
    check();
    await waitFor(() => expect(onVerified).toHaveBeenCalled());
    expect(submit).not.toHaveBeenCalled();
  });
});
