// @vitest-environment node
import { createHmac, randomUUID } from "node:crypto";
import { Pool } from "pg";
import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SiteConsole, SiteSnapshot } from "@pizzaos/domain";
import { createOrderingAuth } from "./auth-runtime";
import { migrateDatabase } from "./database-schema";
import { OrderingError } from "./ordering-error";
import { applyFields, editorialInputs } from "./site-cms/editorial";
import { initialSiteDraft, createSiteEditor, registerSiteRoutes, recordSiteRegistration } from "./site-cms";
import { content, lead } from "./site-cms/validation";

it("limita le modifiche editoriali a campi validi e non ambigui", () => {
  const title = { path: ["seo", "title"], valueJson: '"Verifica"' };
  const draft = applyFields(initialSiteDraft, [title]);
  expect(applyFields(initialSiteDraft, [
    { path: ["plans", "0", "photos"], valueJson: "null" },
  ]).plans[0].photos).toBeNull();
  expect(draft.seo.title).toBe("Verifica");
  expect(initialSiteDraft.seo.title).not.toBe("Verifica");
  for (const patch of [
    { ...title, path: ["__proto__", "title"] }, { ...title, path: ["sections", "length"] },
    { ...title, path: ["leads"] }, { ...title, valueJson: "null" }, { ...title, remove: true as const },
  ]) expect(() => applyFields(initialSiteDraft, [patch])).toThrow();
  expect(() => applyFields(initialSiteDraft, [title, title])).toThrow();
  expect(editorialInputs.publish.safeParse({ draftRevision: 1, publishedRevision: 0 }).success).toBe(false);
  expect(editorialInputs.read.safeParse({ source: "leads" }).success).toBe(false);
});

it("keeps the shipped offer valid and blocks scripts, duplicate slots and Complete activation", () => {
  expect(content.parse(initialSiteDraft)).toEqual(initialSiteDraft);
  const items = structuredClone(initialSiteDraft);
  items.sections[0].href = "javascript:alert(1)";
  expect(content.safeParse(items).success).toBe(false);
  items.sections[0] = items.sections[1];
  expect(content.safeParse(items).success).toBe(false);
  const invalid = structuredClone(initialSiteDraft);
  invalid.plans[2].availability = "trial";
  expect(content.safeParse(invalid).success).toBe(false);
});
it("valida anche URL, immagini e correlazioni delle pagine nascoste", () => {
  const pages = structuredClone(initialSiteDraft.pages);
  const valid = () => content.safeParse({ ...initialSiteDraft, pages }).success;
  for (const slug of ["api", "funzionalita", "confronta-piani", "privacy", "../demo", "a?b", pages[1].slug]) {
    pages[0].slug = slug;
    expect(valid()).toBe(false);
  }
  pages[0].slug = "pagina-test";
  expect(valid()).toBe(true);
  pages[0].related = ["asporto"];
  expect(valid()).toBe(false);
  pages[0].related = ["ordini", "ordini"];
  expect(valid()).toBe(false);
  pages[0].related = [];
  for (const image of ["javascript:alert(1)", "http://example.test/x", "/images/../api/demo-request"]) {
    pages[0].sections[0].image = image;
    expect(valid()).toBe(false);
  }
  pages[0].sections[0].image = "http://localhost:3114/v1/site/images/test";
  expect(valid()).toBe(true);
  expect(() => applyFields(initialSiteDraft, [{ path: ["pages"], remove: true }])).toThrow();
  expect(() => applyFields(initialSiteDraft, [{ path: ["pages"], valueJson: "null" }])).toThrow();
  expect(editorialInputs.read.parse({ source: "draft", field: "pages" }).field).toBe("pages");
});
it("accetta il solo recapito per contatti ma non per richieste demo", () => {
  const contact = {requestId: randomUUID(), kind:"contact", contact:"+39 333 123 4567", name:"", message:""};
  expect(lead.safeParse(contact).success).toBe(true);
  expect(lead.safeParse({...contact,contact:"info@example.org"}).success).toBe(true);
  expect(lead.safeParse({...contact,contact:""}).success).toBe(false);
  expect(lead.safeParse({...contact,kind:"demo"}).success).toBe(false);
});
const connectionString = process.env.PIZZAOS_TEST_DATABASE_URL;
describe.skipIf(!connectionString)("CMS PostgreSQL", () => {
  const schema = "site_" + randomUUID().replaceAll("-", "");
  const owner = new Pool({ connectionString });
  const pool = new Pool({ connectionString, options: "-c search_path=" + schema });
  const app = Fastify();
  const url = "/v1/pilot/platform/site";
  const headers = { authorization: "admin" };
  const post = (payload: object, path = url) => app.inject({ method: "POST", url: path, headers, payload });
  const state = async () => (await app.inject({ url, headers })).json<SiteConsole>();
  const live = async () => (await app.inject("/v1/site")).json<SiteSnapshot>();
  beforeAll(async () => {
    const db = new URL(connectionString!);
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) ||
      db.pathname !== "/pizzaos_individual_test"
    )
      throw Error("Database di test richiesto");
    await owner.query("CREATE SCHEMA " + schema);
    await migrateDatabase(pool);
    app.setErrorHandler((error, _, reply) => {
      if (error instanceof OrderingError)
        return reply
          .code(error.code === "forbidden" ? 403 : error.code === "revision_conflict" ? 409 : 400)
          .send({ code: error.code });
      return reply.send(error);
    });
    registerSiteRoutes(app, {
      pool,
      superadminEmails: ["admin@example.org"],
      mailEndpoint: "https://mail.example.test",
      mediaOrigin: "https://api.example.org",
      authenticate: async (req) => ({
        id: "test",
        name: "test",
        email: req.headers.authorization === "admin" ? "admin@example.org" : "user@example.org",
      }),
    });
  });
  afterAll(async () => {
    await app.close();
    await pool.end();
    if (
      connectionString &&
      ["localhost", "127.0.0.1", "[::1]"].includes(new URL(connectionString).hostname) &&
      new URL(connectionString).pathname === "/pizzaos_individual_test"
    )
      await owner.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
    await owner.end();
  });
  it("restricts the landing credential to anonymous acquisition, including when forwarded by a proxy", async () => {
    const origin = "https://admin.example.org";
    const secret = randomUUID();
    const auth = createOrderingAuth({
      pool,
      secret: randomUUID(),
      proxySecret: randomUUID(),
      origins: [origin],
      googleClientId: "local",
      googleClientSecret: "local",
      smtpUrl: "smtp://localhost",
      emailFrom: "test@example.org",
      demoHandoff: { origin: "https://www.example.org", secret },
    });
    const key = createHmac("sha256", secret).update("pizzaos:site-proxy:v1").digest("hex");
    const headers = { "x-pizzaos-origin": origin, "x-pizzaos-proxy-secret": key };
    const server = Fastify();
    await server.register(rateLimit, { max: 1, timeWindow: 60_000 });
    server.addHook("onRequest", async (req, reply) => {
      if (!auth.authorizeProxy(req)) return reply.code(403).send();
    });
    for (const path of [url, "/v1/site", "/v1/site/leads", "/v1/site/events"]) {
      server.get(path, async () => ({ ok: true }));
      server.post(path, async () => ({ ok: true }));
    }
    try {
      expect((await server.inject({ url: "/v1/site", headers })).statusCode).toBe(200);
      for (const path of ["/v1/site/events", "/v1/site/leads"])
        expect(
          (
            await server.inject({
              url: path,
              method: "POST",
              remoteAddress: path.endsWith("events") ? "127.0.0.5" : "127.0.0.6",
              headers,
            })
          ).statusCode,
        ).toBe(200);
      for (const path of [url, "/v1/site/events"])
        expect(
          (
            await server.inject({
              url: path,
              remoteAddress: path === url ? "127.0.0.3" : "127.0.0.4",
              headers,
            })
          ).statusCode,
        ).toBe(403);
      expect(
        (
          await server.inject({
            url: "/v1/site",
            remoteAddress: "127.0.0.2",
            headers: { ...headers, cookie: "session=x" },
          })
        ).statusCode,
      ).toBe(403);
      expect((await server.inject({ url: "/v1/site", headers })).statusCode).toBe(429);
    } finally {
      await server.close();
    }
  });
  it("denies restaurant users all private paths", async () => {
    for (const path of [url, url + "/version?revision=0"])
      expect((await app.inject(path)).statusCode).toBe(403);
    for (const path of [url, url + "/image"])
      expect((await app.inject({ method: "POST", url: path, payload: {} })).statusCode).toBe(403);
  });
  it("merges independent edits, rejects competing changes and isolates preview, publication and restoration", async () => {
    const initialPublic = await live();
    const expected = (await state()).draft;
    expect(initialPublic.content.pages).toEqual([]);
    expect(expected.content.pages).toHaveLength(8);
    const save = (title: string, subtitle = expected.content.sections[0].subtitle) => {
      const copy = structuredClone(expected.content);
      copy.sections[0] = { ...copy.sections[0], title, subtitle };
      return post({ action: "save", expected, content: copy });
    };
    const responses = await Promise.all([save("Nuovo"), save(expected.content.sections[0].title, "Testo")]);
    expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
    expect((await state()).draft.content.sections[0]).toMatchObject({ title: "Nuovo", subtitle: "Testo" });
    expect((await save("Altro")).statusCode).toBe(409);
    expect(await live()).toEqual(initialPublic);
    const publish = (draftRevision: number) =>
      post({ action: "publish", draftRevision, publishedRevision: 0 });
    expect((await publish(1)).statusCode).toBe(409);
    expect((await publish(2)).statusCode).toBe(200);
    expect((await publish(2)).statusCode).toBe(409);
    expect((await live()).revision).toBe(2);
    expect(
      (await post({ action: "restore", revision: 0, draftRevision: 2 })).json<SiteConsole>().draft.content,
    ).toEqual(expected.content);
    expect((await live()).revision).toBe(2);
  });
  it("records a single contact and revenue per signup even with retries, multiple invoices and duplicate assignments", async () => {
    const assignment = { experiment: "hero", variant: "A" };
    const attribution = {
      revision: 0,
      cta: "pricing", medium: "referral",
      assignments: [assignment, assignment, { ...assignment, variant: "D" }],
    };
    const payload = {
      requestId: randomUUID(),
      kind: "waitlist",
      name: "Cliente",
      contact: "test@example.org",
      message: "",
      attribution,
    };
    const send = () => post(payload, "/v1/site/leads");
    const mail=vi.spyOn(globalThis,"fetch").mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValue(Response.json({success:true}));
    try {
      expect((await Promise.all([send(), send()])).map((r) => r.statusCode)).toEqual([200, 200]);
      expect((await post({ ...payload, name: "Altro" }, "/v1/site/leads")).statusCode).toBe(409);
      expect((await send()).statusCode).toBe(200);
      expect(mail).toHaveBeenCalledTimes(2);
      expect(mail.mock.calls[0][1]?.body?.toString()).toContain("emailOrPhone=test%40example.org");
      for (const [, init] of mail.mock.calls) {
        expect(new URLSearchParams(init?.body?.toString()).get("message")).toBe(
          "Tipo di richiesta — Lista d’attesa Complete\nProvenienza — Sezione prezzi\nMezzo — referral",
        );
      }
    } finally { mail.mockRestore(); }
    const event = { requestId: "view", kind: "view", attribution };
    for (let i = 0; i < 2; i++) expect((await post(event, "/v1/site/events")).statusCode).toBe(200);
    const db = await pool.connect();
    try {
      await db.query(
        "INSERT INTO pizzaos_restaurant_onboarding(id,owner_id,owner_email,details,store_id,paid_initial) VALUES('r','u','test@example.org','{}','s',true)",
      );
      for (const id of ["1", "2"])
        await db.query("INSERT INTO pizzaos_restaurant_invoices VALUES($1,'r',$2)", [
          id,
          { paidCents: 4900, status: "paid" },
        ]);
      await recordSiteRegistration(db, "r", attribution);
    } finally {
      db.release();
    }
    const { metrics, leads } = await state();
    expect(leads).toHaveLength(1);
    expect(metrics).toEqual([
      { ...assignment, views: 1, clicks: 0, signups: 1, subscriptions: 1, revenueCents: 9800, leads: 1 },
    ]);
    const edit = { action: "lead", id: leads[0].id, revision: 0, status: "contacted", notes: "Preventivo" };
    expect((await post(edit)).statusCode).toBe(200);
    expect((await post({ ...edit, notes: "Altro" })).statusCode).toBe(409);
    expect(JSON.stringify(await live())).not.toContain("test@example.org");
  });
  it("non comunica una provenienza scartata al salvataggio", async () => {
    const mail = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ success: true }));
    try {
      const request = {
        requestId: randomUUID(), kind: "contact", name: "", contact: "test@example.org", message: "",
        attribution: { revision: 999999, assignments: [], cta: "contact", source: "sito" },
      };
      expect((await post(request, "/v1/site/leads")).statusCode).toBe(200);
      expect(mail).toHaveBeenCalledTimes(1);
      expect(new URLSearchParams(mail.mock.calls[0][1]?.body?.toString()).get("message"))
        .toBe("Tipo di richiesta — Contatti");
    } finally { mail.mockRestore(); }
  });
  it("strips unpublished sections, their FAQ and their experiments from the public response", async () => {
    const expected = (await state()).draft;
    const content = structuredClone(expected.content);
    for (const section of content.sections) {
      if (section.id === "hero" || section.id === "faq") section.visible = false;
    }
    const result = (await post({ action: "save", expected, content })).json<SiteConsole>();
    const published = await post({
      action: "publish",
      draftRevision: result.draft.revision,
      publishedRevision: result.published.revision,
    });
    expect(published.statusCode).toBe(200);
    const snapshot = await live();
    expect(snapshot.content.faq).toEqual([]);
    expect(snapshot.content.experiments).toEqual([]);
    expect(snapshot.content.sections.some((s) => !s.visible)).toBe(false);
    expect((await state()).draft.content).toEqual(content);
  });
  it("paginates contacts sharing a timestamp without skips or duplicate IDs", async () => {
    await pool.query(
      "INSERT INTO pizzaos_site_leads(id,payload) SELECT 'page-'||i,'{}'::jsonb FROM generate_series(1,44) i",
    );
    const first = await state();
    expect(first.leads).toHaveLength(40);
    expect(first.leadsCursor).toBe(first.leads.at(-1)?.id);
    const path = url + "/leads?before=" + first.leadsCursor;
    expect((await app.inject(path)).statusCode).toBe(403);
    const next = (await app.inject({ url: path, headers })).json<
      Pick<SiteConsole, "leads" | "leadsCursor">
    >();
    expect(next.leadsCursor).toBeUndefined();
    const ids = [...first.leads, ...next.leads].map((l) => l.id);
    expect(new Set(ids.filter((id) => id.startsWith("page-"))).size).toBe(44);
  });
  it("serves only decoded and re-encoded images", async () => {
    const upload = (bytes: Buffer) =>
      post({ dataUrl: "data:image/png;base64," + bytes.toString("base64") }, url + "/image");
    expect((await upload(Buffer.from("<svg/>"))).statusCode).toBe(400);
    const response = await upload(
      await sharp({ create: { width: 3, height: 3, channels: 3, background: "red" } })
        .png()
        .toBuffer(),
    );
    const uploaded = structuredClone(initialSiteDraft);
    uploaded.pages[0].sections[0].image = response.json<{ url: string }>().url;
    expect(content.safeParse(uploaded).success).toBe(true);
    const image = await app.inject(new URL(response.json().url).pathname);
    expect(image.headers["content-type"]).toContain("image/webp");
  });
  it("riconcilia scritture editoriali concorrenti e risposte perse senza esporre contatti", async () => {
    const email = "admin@example.org";
    const editor = createSiteEditor(pool, "https://api.example.org", [email]);
    await expect(editor.read("other@example.org", { source: "draft" })).rejects.toMatchObject({ code: "forbidden" });
    const first = await editor.read(email, { source: "draft" });
    const save = (key: string, value: string) => editor.save(email, {
      revision: first.revision, changes: [{ path: ["seo", key], valueJson: JSON.stringify(value) }],
    });
    await Promise.all([save("title", "Prova MCP"), save("description", "Descrizione MCP")]);
    await expect(save("title", "Diverso")).rejects.toMatchObject({ code: "revision_conflict" });
    const next = await editor.read(email, { source: "draft", field: "seo" });
    expect(next.content).toEqual({ seo: expect.objectContaining({ title: "Prova MCP", description: "Descrizione MCP" }) });
    expect(Object.keys(next).sort()).toEqual(["content", "draftRevision", "publishedRevision", "revision"]);
    expect(next.publishedRevision).toBe(first.publishedRevision);
    expect((await save("title", "Prova MCP")).draftRevision).toBe(next.draftRevision);
    const publish = { confirm: true as const, publishedRevision: next.publishedRevision, draftRevision: next.draftRevision };
    await expect(editor.publish(email, { ...publish, draftRevision: first.revision })).rejects.toMatchObject({ code: "revision_conflict" });
    await editor.publish(email, publish);
    expect((await editor.read(email, { source: "published" })).revision).toBe(next.revision);
    await expect(editor.publish(email, publish)).rejects.toMatchObject({ code: "revision_conflict" });
    await editor.restore(email, { revision: first.revision, draftRevision: next.revision });
    expect((await editor.read(email, { source: "draft" })).content).toEqual(first.content);
    expect((await editor.read(email, { source: "published" })).revision).toBe(next.revision);
    const page = await editor.history(email, {});
    expect(page.history[0]).not.toHaveProperty("author");
    expect(page).not.toHaveProperty("leads");
  });

  it("consente la modifica e il ripristino di documenti storici vicini al limite", async () => {
    const revision = (await state()).draft.revision + 1;
    const historical: Partial<typeof initialSiteDraft> = structuredClone(initialSiteDraft);
    delete historical.pages;
    while (Buffer.byteLength(JSON.stringify(historical)) < 440000)
      historical.faq!.push({ category: "FAQ", question: "Domanda", answer: "a".repeat(4000) });
    await pool.query("INSERT INTO pizzaos_site_versions(revision,content,author) VALUES($1,$2,'test')",
      [revision, historical]);
    const expected = (await state()).draft;
    expect(Buffer.byteLength(JSON.stringify(expected.content))).toBeGreaterThan(450000);
    const content = structuredClone(expected.content);
    content.pages[0].visible = true;
    expect((await post({ action: "save", expected, content })).statusCode).toBe(200);
    expect((await post({ action: "restore", revision, draftRevision: revision + 1 })).statusCode).toBe(200);
    expect((await state()).draft.content).toEqual(expected.content);
  });

  it("isola le pagine storiche e fonde solo modifiche compatibili prima della pubblicazione", async () => {
    const revision = (await state()).draft.revision + 1;
    await pool.query(`INSERT INTO pizzaos_site_versions(revision,content,author)
      VALUES($1,$2::jsonb - 'pages'::text,'test')`, [revision, initialSiteDraft]);
    const expected = (await state()).draft;
    const before = await live();
    const save = (pages: unknown) => post({ action: "save", expected, content: { ...expected.content, pages } });
    expect(expected.content.pages.every(page => !page.visible)).toBe(true);
    for (const pages of [null, undefined, []]) expect((await save(pages)).statusCode).toBe(400);
    const first = structuredClone(expected.content.pages);
    first[0].visible = true;
    first[0].slug = "nuovo-indirizzo";
    const second = structuredClone(expected.content.pages);
    second[0].title = "Titolo modificato";
    const responses = await Promise.all([save(first), save(second)]);
    expect(responses.map(r => r.statusCode)).toEqual([200, 200]);
    const draft = (await state()).draft;
    expect(draft.content.pages[0]).toMatchObject({ visible: true, slug: first[0].slug, title: second[0].title });
    second[0].title = "Titolo incompatibile";
    expect((await save(second)).statusCode).toBe(409);
    const collision = structuredClone(expected.content.pages);
    collision[1].slug = first[0].slug;
    expect((await save(collision)).statusCode).toBe(400);
    expect((await state()).draft).toEqual(draft);
    expect(await live()).toEqual(before);
    const publish = { action: "publish", draftRevision: draft.revision, publishedRevision: before.revision };
    expect((await post({ ...publish, draftRevision: revision })).statusCode).toBe(409);
    expect((await post(publish)).statusCode).toBe(200);
    expect((await post(publish)).statusCode).toBe(409);
    expect((await live()).content.pages).toEqual([{ ...draft.content.pages[0], related: [] }]);
    expect((await state()).draft.content.pages[0].related.length).toBeGreaterThan(0);
    expect((await post({ action: "restore", revision, draftRevision: draft.revision })).statusCode).toBe(200);
    expect((await state()).draft.content.pages.every(page => !page.visible)).toBe(true);
    expect((await live()).content.pages).toHaveLength(1);
    const editor = createSiteEditor(pool, "https://api.example.org", ["admin@example.org"]);
    expect((await editor.read("admin@example.org", {
      source: "draft", field: "pages",
    })).content).toEqual({ pages: expected.content.pages });
  });

  it("preserva versioni storiche, visibilità disgiunte e pubblicazione esplicita", async () => {
    const revision = (await state()).draft.revision + 1;
    await pool.query(`INSERT INTO pizzaos_site_versions(revision,content,author)
      VALUES($1,$2::jsonb - 'capacityStoryVisible'::text,'test')`, [revision, initialSiteDraft]);
    const expected = (await state()).draft;
    expect(expected.content.capacityStoryVisible).toBe(true);
    const platform = structuredClone(expected.content);
    platform.sections.find(s => s.id === "capacity")!.visible = false;
    const save = (content: object) => post({ action: "save", expected, content });
    for (const capacityStoryVisible of [null, undefined, "false"]) {
      expect((await save({ ...platform, capacityStoryVisible })).statusCode).toBe(400);
    }
    const before = await live();
    const both = await Promise.all([
      save(platform), save({ ...expected.content, capacityStoryVisible: false }),
    ]);
    expect(both.map(r => r.statusCode)).toEqual([200, 200]);
    const draft = (await state()).draft;
    expect(draft.content).toEqual({ ...platform, capacityStoryVisible: false });
    expect(await live()).toEqual(before);
    expect((await post({ action: "publish", draftRevision: draft.revision,
      publishedRevision: before.revision })).statusCode).toBe(200);
    expect((await live()).content.capacityStoryVisible).toBe(false);
    const restored = await post({ action: "restore", revision, draftRevision: draft.revision });
    expect(restored.json<SiteConsole>().draft.content).toEqual(expected.content);
    expect((await live()).content.capacityStoryVisible).toBe(false);
    const editor = createSiteEditor(pool, "https://api.example.org", ["admin@example.org"]);
    expect((await editor.read("admin@example.org", {
      source: "published", field: "capacityStoryVisible",
    })).content).toEqual({ capacityStoryVisible: false });
  });
});
