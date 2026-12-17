import { afterEach, describe, expect, it, vi } from "vitest";
import { siteApi } from "../composition/api/site-api";

afterEach(() => vi.unstubAllGlobals());

const base = "/api/pilot/v1/pilot/platform/site";
const change = { action: "publish", publishedRevision: 4, draftRevision: 5 } as const;
function mockResponses(...pages: unknown[]) {
  const fetcher = vi.fn<typeof fetch>();
  for (const page of pages) fetcher.mockResolvedValueOnce(page instanceof Response ? page : Response.json(page));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

describe("Pagine dei contatti e dello storico", () => {
  it.each(["read", "write"])("ricompone tutte le pagine dopo %s senza ripetere il comando", async action => {
    const fetcher = mockResponses(
      { leads: [{ id: "x:1" }], leadsCursor: "x:1", history: [{ revision: 5 }], historyCursor: 5, metrics: [] },
      { leads: [{ id: "second" }], leadsCursor: "second" },
      { leads: [{ id: "last" }] },
      { history: [{ revision: 4 }], historyCursor: 4 },
      { history: [{ revision: 3 }] }
    );
    const result = await (action === "write" ? siteApi.write(change) : siteApi.read());
    expect(result).toEqual({ metrics: [], leads: [{ id: "x:1" }, { id: "second" }, { id: "last" }],
      history: [{ revision: 5 }, { revision: 4 }, { revision: 3 }] });
    expect(fetcher.mock.calls.map(([url, opts]) => [url, opts?.method])).toEqual([
      [base, action === "write" ? "POST" : "GET"],
      [base + "/leads?before=x%3A1", "GET"], [base + "/leads?before=second", "GET"],
      [base + "/history?before=5", "GET"], [base + "/history?before=4", "GET"]
    ]);
  });

  it.each([
    { leads: [], leadsCursor: "x" },
    { leads: [{ id: "x" }], leadsCursor: "x" },
    { leads: [{ id: "y" }], leadsCursor: "" },
    { leads: [{ id: "y" }], leadsCursor: "x" }
  ])("interrompe il caricamento con pagina vuota o cursore non valido", async page => {
    const fetcher = mockResponses({ leads: [{ id: "x" }], leadsCursor: "x" }, page);
    await expect(siteApi.read()).rejects.toThrow("Caricamento incompleto");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("non accetta uno storico che non avanza", async () => {
    const fetcher = mockResponses({ leads: [], history: [{ revision: 2 }], historyCursor: 2 },
      { history: [{ revision: 2 }], historyCursor: 2 });
    await expect(siteApi.read()).rejects.toThrow("Caricamento incompleto");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("un errore di pagina dopo il commit non dichiara fallita la scrittura", async () => {
    mockResponses({ leads: [], history: [{ revision: 3 }], historyCursor: 3 }, new Response(null, { status: 403 }));
    await expect(siteApi.write(change)).rejects.not.toHaveProperty("status");
  });
});
