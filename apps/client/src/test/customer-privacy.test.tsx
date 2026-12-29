import type { CustomerPrivacyApi, PrivacyReceipt } from "@pizzaos/domain";
import { afterEach, expect, it, vi } from "vitest";
import { cleanupDom, domFireEvent, domScreen, renderDom } from "@pizzaos/testing";
import { ProfilePrivacy } from "../features/customer-profile";

afterEach(cleanupDom);

it("richiede di confermare nuovamente la perdita al cambio di ambito e riconcilia la risposta persa", async () => {
  const requests: PrivacyReceipt[] = [];
  const api: CustomerPrivacyApi = {
    read: vi.fn(async () => ({customerId:"1",data:{},requests})),
    submit: vi.fn(async input => {
      requests.push({id:"first-tab",aliases:[input.requestId],storeId:input.storeId,kind:input.kind,status:"queued",createdAt:new Date().toISOString()});
      throw new Error();
    })
  };
  const edit = vi.fn();
  renderDom(<ProfilePrivacy api={api} customerId="1" storeId="a" storeName="A" edit={edit} refresh={vi.fn()} />);
  domFireEvent.click(domScreen.getByText("Correggi i dati personali"));
  expect(edit).toHaveBeenCalledOnce();
  const select = domScreen.getByRole("combobox");
  domFireEvent.change(select,{target:{value:"account"}});
  domFireEvent.click(domScreen.getByRole("checkbox"));
  domFireEvent.change(select,{target:{value:"store"}});
  const confirm = domScreen.getByText("Conferma cancellazione per questa sede");
  expect(confirm).toHaveProperty("disabled",true);
  domFireEvent.click(domScreen.getByRole("checkbox"));
  domFireEvent.click(confirm);
  await domScreen.findByText(/Richiesta ricevuta/);
  expect(api.read).toHaveBeenCalledOnce();
  expect(api.submit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    kind:"erase",storeId:"a",expectedCustomerId:"1",confirmScope:"store",forfeitPointsAndCoupons:true
  }));
});

it("riusa la stessa intenzione dopo risposta persa e prima lettura negativa", async () => {
  const calls: string[] = [];
  const api: CustomerPrivacyApi = {
    read: async () => ({customerId:"1",data:{},requests:[]}),
    async submit(input) {
      calls.push(input.requestId);
      if (calls.length === 1) throw new Error();
      return {id:input.requestId,storeId:null,kind:input.kind,status:"review",createdAt:new Date().toISOString()};
    }
  };
  renderDom(<ProfilePrivacy api={api} customerId="1" storeId="a" edit={vi.fn()} refresh={vi.fn()} />);
  domFireEvent.change(domScreen.getByRole("combobox"),{target:{value:"account"}});
  domFireEvent.click(domScreen.getByText(/Richiedi assistenza/));
  await domScreen.findByRole("alert");
  domFireEvent.click(domScreen.getByText(/Richiedi assistenza/));
  await domScreen.findByText(/In verifica con PizzaOS/);
  expect(calls).toEqual([calls[0],calls[0]]);
});

it("blocca altre scritture finché non riesce la rilettura", async () => {
  const api: CustomerPrivacyApi = {read:vi.fn().mockRejectedValue(new Error()),submit:vi.fn().mockRejectedValue(new Error())};
  renderDom(<ProfilePrivacy api={api} customerId="1" storeId="a" edit={vi.fn()} refresh={vi.fn()} />);
  domFireEvent.change(domScreen.getByRole("combobox"),{target:{value:"account"}});
  const support = domScreen.getByText(/Richiedi assistenza/);
  domFireEvent.click(support);
  await domScreen.findByRole("alert");
  expect(support).toHaveProperty("disabled",true);
  expect(domScreen.getByText("Verifica esito")).toHaveProperty("disabled",false);
});
