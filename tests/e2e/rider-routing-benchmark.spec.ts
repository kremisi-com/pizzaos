import { expect, test } from "@playwright/test";

test("the route tester compares distance and lateness for the same orders after a clock change", async ({ context, page }) => {
  const admin = "http://admin.localhost:3202";
  await context.addCookies([{ name: "host-test-role", value: "operator", url: admin }]);
  await context.route("https://tile.openstreetmap.org/**", route => route.fulfill({ status: 204 }));
  await page.goto(`${admin}/tester/rider-path`);
  const clock = page.getByLabel("Ora simulata", { exact: true });
  await clock.fill("18:43");
  await page.locator("input[type=file]").setInputFiles({
    name: "ordini.csv",
    mimeType: "text/csv",
    buffer: Buffer.from([
      "id;ricevuto_alle;inizio_fascia;fine_fascia;latitudine;longitudine",
      "1;18:43;19:00;19:30;45,614;8,85",
      "2;18:52;19:30;20:00;45,608;8,854"
    ].join("\r\n"))
  });

  const benchmark = page.getByRole("table", { name: "Benchmark percorsi" });
  const suggested = benchmark.getByRole("row").filter({ hasText: "Giro suggerito PizzaOS" });
  await expect(suggested).toContainText("0 su 2");
  for (const method of ["Giro suggerito PizzaOS", "Ordine di arrivo", "Tappa più vicina", "Prima scadenza della fascia"]) {
    const row = benchmark.getByRole("row").filter({ hasText: method });
    await expect(row).toContainText(/\d[,\d]*\s*km/);
    await expect(row).toContainText(/\d su 2/);
  }
  await clock.fill("20:05");
  await expect(suggested).toContainText("2 su 2");
  await expect(suggested).toContainText("min totali");
});
