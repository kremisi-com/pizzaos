// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { notifyLead } from "./notify-lead";

afterEach(() => vi.unstubAllGlobals());
const endpoint = "https://mail.example.test";
it.each(["demo", "waitlist", "chains", "contact"] as const)(
  "notifica %s una sola volta al primo successo",
  async (kind) => {
    const send = vi.fn().mockResolvedValue(Response.json({ success: true }));
    vi.stubGlobal("fetch", send);
    expect(
      await notifyLead(
        {
          kind,
          requestId: "req",
          name: "Anna",
          contact: "anna@example.test",
          message: "Info",
          store: "Pizza",
        },
        endpoint,
      ),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
    const fields: URLSearchParams = send.mock.calls[0][1].body;
    expect(fields.get("message")?.split("\n")).toEqual([
      expect.stringMatching(/^Tipo di richiesta — .+$/),
      "Nome pizzeria — Pizza",
      "Info",
    ]);
    expect(fields.get("emailOrPhone")).toBe("anna@example.test");
  },
);
it("distingue il nome della pizzeria dal tipo e dal pulsante demo anche senza UTM", async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ success: true }));
  vi.stubGlobal("fetch", send);
  await notifyLead({
    requestId: "req", kind: "demo", name: "Anna Rossi", contact: "anna@example.test",
    store: "Anna", message: "Richiesta demo\nCittà Roma\nConsenso accettato.",
    attribution: { revision: 1, assignments: [{ experiment: "hero", variant: "B" }], cta: "nav-demo" },
  }, endpoint);
  const fields: URLSearchParams = send.mock.calls[0][1].body;
  expect(fields.get("name")).toBe("Anna Rossi");
  expect(fields.get("message")).toBe([
    "Tipo di richiesta — Demo",
    "Nome pizzeria — Anna",
    "Provenienza — Pulsante demo del menu di navigazione",
    "Richiesta demo", "Città Roma", "Consenso accettato.",
  ].join("\n"));
});

it.each([
  ["topic-forno", "Provenienza — Pagina forno"],
  ["personalized", "Provenienza — Dimostrazione personalizzata"],
  ["sconosciuto", undefined],
] as const)("mostra solo i dati disponibili per %s", async (cta, origin) => {
  const send = vi.fn().mockResolvedValue(Response.json({ success: true }));
  vi.stubGlobal("fetch", send);
  await notifyLead({
    requestId: "req", kind: "demo", name: "Anna", contact: "anna@example.test",
    message: "Una domanda\nsu due righe",
    attribution: { revision: 0, assignments: [], cta, source: "sito", medium: " ", campaign: "A & B\r\n2027" },
  }, endpoint);
  const fields: URLSearchParams = send.mock.calls[0][1].body;
  expect(fields.get("message")).toBe([
    "Tipo di richiesta — Demo", origin, "Sorgente — sito", "Campagna — A & B 2027",
    "Una domanda", "su due righe",
  ].filter(Boolean).join("\n"));
});

it("limita i tentativi senza propagare il guasto", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ success: false }))
    .mockRejectedValue(new Error("timeout"));
  vi.stubGlobal("fetch", send);
  expect(
    await notifyLead(
      {
        kind: "contact",
        requestId: "req",
        name: "",
        contact: "+39123456789",
        message: "",
      },
      endpoint,
    ),
  ).toBe(false);
  expect(send).toHaveBeenCalledTimes(2);
});
