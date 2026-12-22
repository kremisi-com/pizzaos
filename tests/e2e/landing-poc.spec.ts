import expected from "./landing-expected.json";
import { expect, test } from "@playwright/test";

const basePort = Number(process.env.PIZZAOS_LANDING_TEST_BASE ?? 3900);
if (!Number.isInteger(basePort) || basePort < 1024 || basePort > 65531) throw new Error("Porta di test non valida.");

// Compila le route Next in parallelo prima di misurare le interazioni.
// Le GET non inviano il modulo e non rilasciano pass.
test.beforeAll(async ({ request }) => {
  await Promise.all([
    request.get(`http://127.0.0.1:${basePort + 1}/poc`, { maxRedirects: 0 }),
    request.get(`http://127.0.0.1:${basePort + 2}/poc`, { maxRedirects: 0 }),
    request.get(`http://127.0.0.1:${basePort + 3}/api/demo-request`),
  ]);
});

test("la landing apre entrambi i POC dopo il modulo senza password", async ({
  page,
  context,
}) => {
  await context.route(
    (url) => !url.hostname.endsWith(".localhost"),
    (route) => route.abort(),
  );
  test.setTimeout(150000);
  await page.goto(`http://landing.localhost:${basePort + 3}`);
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Apri la demo", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("button", { name: "Demo Web-App Cliente" }),
  ).toHaveCount(0);
  await dialog.locator("#demo-name").fill("Mario");
  await dialog.locator("#demo-email").fill("mario@example.test");
  await dialog.locator("#demo-pizzeria").fill("Pizzeria Test");
  await dialog.locator("#demo-policy").check();
  await dialog.getByRole("button", { name: /Apri la Demo/ }).click();
  await expect(
    dialog.getByRole("heading", { name: "Dati inviati!" }),
  ).toBeVisible();
  const destinations = [
    { button: "Demo Web-App Cliente", origin: `http://client.localhost:${basePort + 1}` },
    { button: "Demo Dashboard Admin", origin: `http://admin.localhost:${basePort + 2}` },
  ];
  for (const { button, origin } of destinations) {
    const opened = context.waitForEvent("page");
    await dialog.getByRole("button", { name: button }).click();
    const demo = await opened;
    await expect(demo).toHaveURL(`${origin}/poc`);
    await expect(
      demo.getByRole("complementary", { name: "Modalità demo" }),
    ).toBeVisible();
    await expect(demo.getByLabel("Password demo")).toHaveCount(0);
    const operations = await demo.evaluate(async () => {
      const response = await fetch("/api/pilot/v1/pilot/stores");
      return { status: response.status, body: await response.json() };
    });
    expect(operations.status).toBe(403);
    expect(operations.body).toMatchObject({ code: "demo_session" });
  }
});

test("la home pubblica i canoni visibili e distingue la lista d’attesa", async ({ page, context }) => {
  await context.route(url => !url.hostname.endsWith(".localhost"), route => route.abort());
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`http://landing.localhost:${basePort + 3}`);
  await expect(page.locator("#hero .tag")).toHaveText("Gestionale per pizzerie d’asporto e a domicilio");
  await expect(page.locator("#margin-title")).toHaveText("Per pizzerie d’asporto e a domicilio.");
  const jsonLd = await page.locator('script[type="application/ld+json"]').textContent();
  const [, app] = JSON.parse(jsonLd ?? "[]");
  expect(app.offers).toHaveLength(3);
  for (const offer of app.offers) {
    const card = page.locator("#pricing article").filter({ has: page.getByRole("heading", { name: offer.name, exact: true }) });
    await expect(card).toContainText(offer.price.replace(".", ","));
    await expect(card).toContainText(offer.availability.endsWith("/OutOfStock") ? "Lista d’attesa" : "Prova gratis");
  }
  await page.goto(`http://landing.localhost:${basePort + 3}/?preview=1`);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
});

test("anteprima di una bozza nascosta nel frame del CMS senza uscite o demo", async ({ page, request }) => {
  const admin = `http://admin.localhost:${basePort + 2}/poc`;
  const base = `http://landing.localhost:${basePort + 3}`;
  const { content } = await (await request.get(`http://127.0.0.1:${basePort + 4}/v1/site`)).json();
  const topic = content.pages[0];
  topic.visible = false;
  topic.title = "Anteprima privata";
  await page.goto(admin);
  await page.evaluate(base => {
    const frame = document.createElement("iframe");
    frame.src = base + "/?preview=1";
    frame.width = "1100";
    frame.height = "780";
    window.addEventListener("message", event => {
      if (event.source === frame.contentWindow && event.origin === base && event.data?.type === "pizzaos:ready")
        frame.dataset.ready = "true";
    });
    document.body.replaceChildren(frame);
  }, base);
  await expect(page.locator("iframe")).toHaveAttribute("data-ready", "true");
  await page.evaluate(({ base, content, topic }) => {
    document.querySelector("iframe")!.contentWindow!.postMessage({ type: "pizzaos:preview", content, topic }, base);
  }, { base, content, topic: topic.id });
  const frame = page.frameLocator("iframe");
  await expect(frame.getByRole("heading", { level: 1 })).toHaveText(topic.title);
  await frame.getByRole("main").getByRole("button", { name: "Apri la demo" }).click();
  await expect(frame.getByRole("dialog")).toHaveCount(0);
  await frame.getByRole("navigation", { name: "Pagine correlate" }).getByRole("link").first().click();
  await expect(frame.getByRole("heading", { level: 1 })).toHaveText(topic.title);
});

test("otto pagine pubbliche, metadati, link e demo anche da mobile", async ({ page, context, request }) => {
  const base = `http://landing.localhost:${basePort + 3}`;
  await context.route(url => !url.hostname.endsWith(".localhost"), route => route.abort());
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(base + "/?utm_source=asporto");
  const links = page.getByRole("navigation", { name: "Pagine Tematiche" }).getByRole("link");
  await expect(links).toHaveCount(8);
  const http = `http://127.0.0.1:${basePort + 3}`;
  const sitemap = await (await request.get(http + "/sitemap.xml")).text();
  for (const link of await links.all()) {
    const href = await link.getAttribute("href");
    expect(href).toMatch(/^\/[a-z-]+\?utm_source=asporto$/);
    const canonical = "https://www.pizzaos.app" + href!.split("?")[0];
    const response = await request.get(http + href);
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain("<h1>" + await link.innerText() + "</h1>");
    expect(html).toContain('rel="canonical" href="' + canonical + '"');
    expect(html).toContain("Domande frequenti");
    expect(sitemap).toContain("<loc>" + canonical + "</loc>");
  }
  expect((await request.get(http + "/pagina-inesistente")).status()).toBe(404);
  await links.first().click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gestionale per pizzerie d’asporto");
  await expect(page).toHaveTitle("Gestionale per pizzerie d’asporto | PizzaOS");
  await expect(page.locator('meta[name="og:image:secure_url"]')).toHaveAttribute("content", "https://www.pizzaos.app/images/margherita.jpg");
  await expect(page.locator('meta[name="og:image:type"]')).toHaveAttribute("content", "image/jpeg");
  await expect(page.locator('meta[name="twitter:image:alt"]')).toHaveAttribute("content", "Pizza margherita pronta per il ritiro");
  await expect(page.getByRole("navigation", { name: "Pagine correlate" }).getByRole("link").first())
    .toHaveAttribute("href", "/gestione-forno-pizzeria?utm_source=asporto");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole("main").getByRole("button", { name: "Apri la demo" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator("#demo-email")).toBeVisible();
});

test("la hero copre la prima schermata con le immagini originali", async ({
  page,
  context,
}) => {
  await context.route(
    (url) => !url.hostname.endsWith(".localhost"),
    (route) => route.abort(),
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1844, height: 945 });
  await page.goto(`http://landing.localhost:${basePort + 3}`);
  const hero = page.locator("#hero");
  await expect(hero.getByRole("heading", { level: 1 })).toBeVisible();
  const elements = hero.locator(
    "h1, .intro p, .actions, .intro small, .hero-visual img",
  );
  await expect(elements).toHaveCount(7);
  const delays = await elements.evaluateAll((nodes) =>
    nodes.map((node) => {
      const [animation] = node.getAnimations();
      return animation?.effect?.getTiming().delay;
    }),
  );
  expect(delays).toEqual(expected.delays);
  for (const asset of ["admin-dashboard", "phone-mockup", "delivery-card"]) {
    const image = hero.locator('img[src*="' + asset + '.png"]');
    await expect(image).toBeVisible();
    await expect
      .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  }
  await page.evaluate(() => document.fonts.ready);
  expect(
    await hero.evaluate((el) => el.getBoundingClientRect().bottom),
  ).toBeCloseTo(945, 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const element of await elements.all()) {
    await expect(element).toHaveCSS("animation-name", "none");
    await expect(element).toHaveCSS("opacity", "1");
  }
  await page.setViewportSize({ width: 320, height: 640 });
  expect(
    await hero.evaluate((el) => el.getBoundingClientRect().bottom),
  ).toBeGreaterThanOrEqual(640);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("la cucina completa una fascia, suggerisce la successiva e riparte", async ({ page, context }) => {
  await context.route(url => !url.hostname.endsWith(".localhost"), route => route.abort());
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`http://landing.localhost:${basePort + 3}/`);
  const scene = page.locator("#capacity .stage");
  await scene.scrollIntoViewIfNeeded();
  await expect(scene).toContainText("30/30");
  await expect(scene).toContainText("Non disponibile");
  await expect(scene).toContainText("Consigliato✓");
  await expect(scene).toContainText("18/30");
  await expect(scene).toContainText("16/30");
  await expect(scene).not.toContainText("Consigliato");
});

test("la sezione AI entra una volta allo scorrimento", async ({ page, context }) => {
  await context.route(
    (url) => !url.hostname.endsWith(".localhost"),
    (route) => route.abort(),
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`http://landing.localhost:${basePort + 3}`);
  const content = page.locator("#ai > .limit");
  await expect(content).toHaveCSS("opacity", "0");
  await content.evaluate((element) => {
    element.addEventListener("transitionrun", (event) => {
      if (event.target === element && event instanceof TransitionEvent &&
          event.propertyName === "opacity") {
        element.setAttribute("data-entries", String(Number(element.getAttribute("data-entries")) + 1));
      }
    });
  });
  await content.scrollIntoViewIfNeeded();
  await expect(content).toHaveCSS("opacity", "1");
  await expect(content).toHaveAttribute("data-entries", "1");
  await page.locator("#hero").scrollIntoViewIfNeeded();
  await expect(content).not.toBeInViewport();
  await content.scrollIntoViewIfNeeded();
  await expect(content).toHaveCSS("opacity", "1");
  await expect(content).toHaveAttribute("data-entries", "1");
});

test("la home mostra la capacità statica e apre il confronto su una pagina dedicata", async ({
  page,
  context,
}) => {
  await context.route(
    (url) => !url.hostname.endsWith(".localhost"),
    (route) => route.abort(),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(
    `http://landing.localhost:${basePort + 3}/?utm_source=roma&utm_medium=referral&utm_campaign=pizzaos`,
  );
  await expect(page.locator(".stage")).toHaveCount(2);
  const capacity = page.locator("#capacity .stage");
  await expect(capacity).toContainText("30/30");
  await expect(capacity).toContainText("18/30");
  await expect(capacity).toContainText("Consigliato✓");
  await expect(page.locator("#ai > .limit")).toHaveCSS("opacity", "1");
  await expect(page.locator("#ai > .limit")).toHaveCSS("transition-duration", "0s");
  await expect(page.locator("#ai .chat")).toHaveCount(2);
  await expect(page.locator("#piani .cards article")).toHaveCount(3);
  await expect(page.locator("table")).toHaveCount(0);
  for (const width of [1844, 1025, 390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    const footer = page.getByRole("contentinfo");
    await footer.evaluate((el) => el.scrollIntoView({ block: "end" }));
    const logo = await footer.getByRole("img").boundingBox();
    expect(logo?.x).toBeGreaterThan(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    expect(
      await page
        .locator('header a[href^="#"],footer a[href^="#"]')
        .evaluateAll(
          (links) =>
            links.filter(
              (link) =>
                !document.getElementById(link.getAttribute("href")!.slice(1)),
            ).length,
        ),
    ).toBe(0);
    const whatsapp = await page.locator(".float").boundingBox();
    expect(820 - whatsapp!.y - whatsapp!.height).toBeCloseTo(expected.bottom);
    expect(width - whatsapp!.x - whatsapp!.width).toBeCloseTo(expected.right);
    const legal = await footer
      .locator('[aria-label="Link legali"]')
      .boundingBox();
    expect(legal!.y + legal!.height).toBeLessThan(whatsapp!.y);
  }
  await page.getByRole("link", { name: "Confronta tutti i piani" }).click();
  await expect(page).toHaveURL(/confronta-piani\?.*utm_source=roma/);
  await expect(page.locator("table").first()).toBeVisible();
  const orders = page.getByRole("table", { name: "Ordini e consegne" });
  const headings = orders.getByRole("rowheader");
  for (const [index, title] of expected.orders.entries()) {
    await expect(headings.nth(index)).toContainText(title);
  }
  for (const table of await page.getByRole("table").all()) {
    let future = false;
    for (const row of await table.locator("tbody tr").all()) {
      const included = (await row.locator("td").allTextContents()).includes("Inclusa");
      if (!included) future = true;
      else expect(future, await row.innerText()).toBe(false);
    }
  }
  await page.evaluate(() => document.fonts.ready);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBe(320);
  await expect(
    page
      .locator("table")
      .first()
      .getByRole("columnheader", { name: "Complete" }),
  ).toBeInViewport();
  await page.getByRole("main").getByRole("link", { name: "Prezzi" }).click();
  await expect(page).toHaveURL(/#piani$/);
  await expect(page.locator("#piani")).toBeInViewport();
});

test("navbar, contatti e recupero della richiesta demo", async ({
  page,
  context,
}) => {
  await context.route(
    (url) => !url.hostname.endsWith(".localhost"),
    (route) => route.abort(),
  );
  await page.goto(`http://landing.localhost:${basePort + 3}`);
  const header = page.getByRole("banner");
  await expect(header.getByText("Accedi")).toHaveCount(0);
  const toggle = header.getByRole("button", { name: "Funzionalità" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await header.getByRole("link", { name: "Contatti" }).click();
  await expect(page.locator("#contact-email-or-phone")).toBeInViewport();
  const bodies: string[] = [];
  await page.route("**/api/demo-request", async (route) => {
    bodies.push(route.request().postData()!);
    if (bodies.length === 1) return route.abort();
    return route.continue();
  });
  await page
    .locator("#hero")
    .getByRole("button", { name: /Apri la demo/ })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(page.locator("main").locator("..")).toHaveAttribute("inert", "");
  await dialog.locator("#demo-name").fill("Anna");
  await dialog.locator("#demo-email").fill("anna@example.test");
  await dialog.locator("#demo-pizzeria").fill("Pizzeria Test");
  await dialog.locator("#demo-policy").check();
  await dialog.getByRole("button", { name: /Apri la Demo/ }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.locator("#demo-name")).toBeDisabled();
  await dialog.getByRole("button", { name: /Apri la Demo/ }).click();
  await expect(
    dialog.getByRole("button", { name: "Demo Web-App Cliente" }),
  ).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toBe(bodies[0]);
});
