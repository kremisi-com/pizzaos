import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { emptyOrderingState } from "../postgres-repository";
import { snapshot } from "../store-duplication";
import { transferDemo, type TransferAdapter, type TransferContext } from "./demo-transfer";

const options = { menu: true, photos: true, promotions: false, branding: true, schedule: true, delivery: true };
const preview = { mode: "preview", options };
const registration = { provisioned: true, storeId: "real", ownerId: "owner", name: "Existing", location: "viaroma1", revision: "a" };

function fixture() {
  const state = emptyOrderingState();
  state.stores.demo = { id: "demo", name: "Demo", address: "Via Roma 1", acceptingOrders: true,
    latitude: 42, longitude: 13, slots: [], ingredients: [{ id: "i", name: "Sale", stock: 3 }],
    checkoutCard: "acct_test", contactEmail: "private", logoImageId: "picture", products: [
      { id: "p", name: "Pizza", description: "", priceCents: 500, available: true, ingredients: { i: 1 },
        allergens: [], options: [], imageId: "picture" }
    ], deliveryBands: [{ upToKm: 3, feeCents: 100, minimumCents: 200 }] };
  const ctx: TransferContext = { sourceTarget: "sandbox", destinationTarget: "production", t024Verified: true,
    authorizedActor: "admin", demoId: "demo", commercialDemo: true, owner: { id: "owner", verified: true, email: "a@example.org" },
    address: "Via Roma 1", ambiguous: false, source: snapshot(state, "demo"), mediaRevision: "v1", registrations: [] };
  const adapter: TransferAdapter = {
    async directory() { return []; },
    async transact(_actor, _demo, _request, _status, decide) {
      const { response, commit } = decide(ctx);
      if (commit) ctx.receipt = commit;
      return response;
    }
  };
  const send = (input: unknown) => transferDemo(adapter, "admin", "demo", input);
  async function prepare(selection = options) {
    const view = await send({ mode: "preview", options: selection });
    if (view.status !== "preview") throw Error();
    return { mode: "apply", revision: view.revision, requestId: randomUUID(), options: selection,
      ownershipVerified: true, promotionsVerified: false };
  }
  return { ctx, send, prepare, adapter };
}

it("blocks the runtime without an adapter and refuses forged authority", async () => {
  await expect(transferDemo(undefined, "admin", "demo", preview)).rejects.toMatchObject({ statusCode: 503 });
  const { send, adapter } = fixture();
  await expect(send({ ...preview, t024Verified: true })).rejects.toMatchObject({ statusCode: 400 });
  await expect(transferDemo(adapter, "other", "demo", preview)).rejects.toMatchObject({ statusCode: 403 });
});

it.each([{ sourceTarget: "pilot" }, { destinationTarget: "sandbox" }, { t024Verified: false },
  { commercialDemo: false }, { ambiguous: true }, { mediaRevision: "v2" }, { registrations: [registration] },
  { owner: { id: "owner", verified: false, email: "a@example.org" } }])("rechecks %o before writing", async change => {
  const { ctx, send, prepare } = fixture();
  const command = await prepare();
  Object.assign(ctx, change);
  await expect(send(command)).rejects.toThrow();
  expect(ctx.receipt).toBeUndefined();
});

it("copies once, with clean operational state and new media IDs, and recovers a lost reply", async () => {
  const { ctx, send, prepare } = fixture();
  const command = await prepare();
  const outcome = await Promise.allSettled([send(command), send({ ...command, requestId: randomUUID() })]);
  expect(outcome.map(row => row.status)).toEqual(["fulfilled", "rejected"]);
  const copy = ctx.receipt?.copy;
  expect(copy?.target).toMatchObject({ acceptingOrders: false, pendingCopySetup: true, latitude: 0,
    ingredients: [{ stock: null }], products: [{ priceCents: 500 }], deliveryBands: [{ feeCents: 100 }] });
  expect(copy?.media).toEqual([{ sourceId: "picture", targetId: copy?.target.logoImageId }]);
  expect(copy?.target.logoImageId).not.toBe("picture");
  expect(JSON.stringify(copy?.target)).not.toMatch(/acct_test|private|Via Roma/);
  expect(ctx.source.logoImageId).toBe("picture");
  ctx.t024Verified = false;
  ctx.address = "";
  ctx.mediaRevision = "";
  expect(await send({ mode: "status", requestId: command.requestId })).toEqual(await send(command));
  await expect(send({ ...command, options: { ...options, photos: false } })).rejects.toThrow();
});

it("rejects mismatched source and stale prices even with a cached revision", async () => {
  const { ctx, send, prepare } = fixture();
  const command = await prepare();
  ctx.source.products[0].priceCents++;
  await expect(send(command)).rejects.toThrow();
  ctx.source.sourceId = "other";
  await expect(prepare()).rejects.toThrow();
  expect(ctx.receipt).toBeUndefined();
});

it("only links verified existing stores and rejects ambiguous or mismatched ownership", async () => {
  const { ctx, send, prepare } = fixture();
  ctx.registrations = [{ ...registration, ownerId: "other" }];
  await expect(prepare()).rejects.toThrow();
  ctx.registrations = [{ ...registration, provisioned: false }];
  await expect(prepare()).rejects.toThrow();
  ctx.registrations = [registration, registration];
  await expect(prepare()).rejects.toThrow();
  ctx.registrations = [registration];
  expect(await send(await prepare())).toEqual({ status: "linked", storeId: "real", name: "Existing" });
  expect(ctx.receipt?.copy).toBeUndefined();
});

it("requires manual checks bound to selection and revision", async () => {
  const { ctx, send, prepare } = fixture();
  ctx.source.items.push({ id: "offer", suspended: false, published: { title: "Test", caption: "", description: "",
    imageId: null, imagePosition: { x: 0, y: 0 }, startsAt: null, endsAt: null, inHome: false,
    productId: "p", offer: { kind: "price", value: 100 } } });
  const command = await prepare({ ...options, promotions: true });
  await expect(send(command)).rejects.toThrow();
  await expect(send({ ...command, ownershipVerified: false, promotionsVerified: true })).rejects.toThrow();
  await expect(send({ ...command, options })).rejects.toThrow();
  await send({ ...command, promotionsVerified: true });
  expect(ctx.receipt?.copy?.offers?.items).toHaveLength(1);
});
