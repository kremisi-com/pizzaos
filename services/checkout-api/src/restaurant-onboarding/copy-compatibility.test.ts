// @vitest-environment node
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { expect, it, vi } from "vitest";
import { hash } from "../store-duplication";
import { environmentCopy, type CopyNetwork } from "./environment-copy";
import { open, seal } from "./transfer-source";

function fixture() {
  const pool = new Pool();
  const connect = vi.spyOn(pool, "connect").mockImplementation(() => { throw Error("database non richiesto"); });
  const setup = (target: CopyNetwork["target"], letter: string) => {
    const keys = generateKeyPairSync("ed25519");
    const config: CopyNetwork = { target, key: keys.privateKey, admins: new Set(), peers: {}, release: letter.repeat(40) };
    return { keys, config, api: environmentCopy(pool, config) };
  };
  const pilot = setup("pilot", "a");
  const sandbox = setup("sandbox", "b");
  const production = setup("production", "c");
  const issue = vi.fn(async () => { throw Error("invito non richiesto"); });
  sandbox.config.issue = issue;
  for (const from of [pilot, sandbox, production]) {
    for (const to of [pilot, sandbox, production]) {
      if (from !== to) from.config.peers[to.config.target] = {
        key: to.keys.publicKey, send: message => to.api.receive(from.config.target, message)
      };
    }
  }
  return { pilot, sandbox, production, issue, connect };
}

it("verifica le tre direzioni senza leggere o scrivere sedi e senza creare inviti", async () => {
  const { pilot, sandbox, production, issue, connect } = fixture();
  const remote = { copy: true, release: production.config.release };
  await expect(pilot.api.probe("sandbox")).resolves.toEqual({
    copy: true, access: true, release: sandbox.config.release, downstream: remote
  });
  await expect(pilot.api.probe("production")).resolves.toEqual({ ...remote, access: null });
  await expect(production.api.probe("sandbox")).rejects.toThrow();
  await expect(sandbox.api.probe("sandbox")).rejects.toThrow();
  delete sandbox.config.peers.production;
  delete sandbox.config.issue;
  await expect(pilot.api.probe("sandbox")).resolves.toEqual({
    copy: true, access: false, release: sandbox.config.release, downstream: null
  });
  expect(connect).not.toHaveBeenCalled();
  expect(issue).not.toHaveBeenCalled();
});

it("distingue compatibilità copie e accesso, blocca replay, chiave errata e risposte legacy", async () => {
  const { pilot, sandbox, production } = fixture();
  const capabilities = { copy: "pizzaos-copy-2", access: "pizzaos-sandbox-access-1", release: sandbox.config.release };
  const peer = pilot.config.peers.sandbox!;
  peer.send = async ticket => seal(sandbox.config.key, { ...capabilities, challenge: hash(open(pilot.keys.publicKey, ticket)) });
  await expect(pilot.api.probe("sandbox")).resolves.toMatchObject({ copy: false, access: true });
  capabilities.copy = "pizzaos-copy-1";
  capabilities.access = "pizzaos-sandbox-access-2";
  await expect(pilot.api.probe("sandbox")).resolves.toMatchObject({ copy: true, access: false });
  peer.send = async () => seal(sandbox.config.key, { ...capabilities, challenge: "replay" });
  await expect(pilot.api.probe("sandbox")).rejects.toThrow();
  peer.send = async ticket => seal(production.config.key, { ...capabilities, challenge: hash(open(pilot.keys.publicKey, ticket)) });
  await expect(pilot.api.probe("sandbox")).rejects.toThrow();
  peer.send = async () => { throw Error("Canale non disponibile"); };
  await expect(pilot.api.probe("sandbox")).rejects.toThrow();
});

it("rifiuta richieste non autentiche, scadute o rivolte ad altri ambienti", async () => {
  const { pilot, sandbox } = fixture();
  const ticket = { protocol: "pizzaos-peer-probe-1", origin: "pilot", destination: "sandbox",
    release: pilot.config.release, nonce: randomUUID(), issued: Date.now() };
  for (const change of [{ issued: 0 }, { destination: "production" }, { origin: "sandbox" }, { release: "" }]) {
    await expect(sandbox.api.receive("pilot", seal(pilot.config.key, { ...ticket, ...change }))).rejects.toThrow();
  }
  await expect(sandbox.api.receive("pilot", ticket)).rejects.toThrow();
});
