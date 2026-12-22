// @vitest-environment node
import { NextRequest } from "next/server";
import { expect, it } from "vitest";
import { middleware } from "../../middleware";

it.each(["/ordina/checkout", "/ordina/gruppo/uno", "/ordina/carrello"])("rimuove i parametri Stripe prima del rendering di %s", async path => {
  const page = "https://pizza.test" + path;
  const response = await middleware(new NextRequest(page + "?tentativo=abc&payment_intent_client_secret=private&payment_intent=pi_1&redirect_status=succeeded"));
  expect(response.headers.get("location")).toBe(page + "#ritorno-satispay=abc");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("cache-control")).toBe("no-store");
});

it("mantiene il vincolo all'ordine individuale sul ritorno dal wallet", async () => {
  const page = "https://pizza.test/ordina/checkout";
  const response = await middleware(new NextRequest(page + "?tentativo=abc&ordine=1&payment_intent_client_secret=private"));
  expect(response.headers.get("location")).toBe(page + "#ritorno-ordine=abc");
});
