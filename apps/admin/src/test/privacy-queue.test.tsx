import { afterEach, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import { PrivacyRequests } from "../features/restaurant-onboarding/privacy-queue";

afterEach(cleanupDom);
it("permette di chiudere solo l'assistenza e richiede una rilettura su esito incerto", async () => {
  const control = vi.fn().mockResolvedValueOnce([
    { id:"case",email:"one@example.com",kind:"assistance",reason:"assistance",createdAt:new Date().toISOString() },
    { id:"hold",email:"two@example.com",kind:"erase",reason:"hold",createdAt:new Date().toISOString() }
  ]).mockRejectedValueOnce(new Error());
  renderDom(<PrivacyRequests control={control} />);
  domFireEvent.click(domScreen.getByText("Consulta richieste"));
  await domScreen.findByText("Vincolo o contestazione");
  domFireEvent.click(domScreen.getByText("Segna assistenza come conclusa"));
  expect(control).toHaveBeenLastCalledWith(expect.anything(),{id:"case",expected:"review"});
  await domScreen.findByRole("alert");
  expect(domScreen.queryByText("Segna assistenza come conclusa")).toBeNull();
});
