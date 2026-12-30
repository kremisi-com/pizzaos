import { randomUUID, type KeyObject } from "node:crypto";
import { copyDestinations, type ReleaseTarget, type StoreCopyDestination } from "@pizzaos/domain";
import { z } from "zod";
import { hash } from "../store-duplication";
import { open, seal, unavailable } from "./transfer-source";

interface Peer {
  key: KeyObject;
  send(message: ReturnType<typeof seal>, timeoutMs?: number): Promise<unknown>;
}

export interface CopyNetwork {
  onSandboxCreated?: (storeId: string) => Promise<void>;
  issue?: (actor: { name: string; email: string }, requestId: string) => Promise<{ url: string }>;
  target: ReleaseTarget; release: string; key: KeyObject; admins: Set<string>;
  peers: Partial<Record<ReleaseTarget, Peer>>;
}

// Each wire format evolves independently. Bump copy for incompatible changes
// to commands, snapshots, media, receipts or their semantics.
export const copyProtocol = "pizzaos-copy-1";
export const accessProtocol = "pizzaos-sandbox-access-1";
export const releaseId = z.string().regex(/^[a-f0-9]{40}$/);
const probeProtocol = "pizzaos-peer-probe-1";
const request = z.strictObject({
  protocol: z.literal(probeProtocol), origin: z.enum(["pilot", "sandbox"]),
  destination: z.enum(["sandbox", "production"]), release: releaseId,
  issued: z.number().int(), nonce: z.uuid()
});
const response = z.strictObject({
  challenge: z.string(), release: releaseId, copy: z.string().min(1), access: z.string().min(1).nullable(),
  downstream: z.strictObject({ release: releaseId, copy: z.boolean() }).nullable().optional()
});
type Probe = { release: string; copy: boolean; access: boolean | null;
  downstream?: { release: string; copy: boolean } | null };

export function copyCompatibility(network: CopyNetwork, peer: (id: ReleaseTarget) => Peer) {
  async function probe(destination: StoreCopyDestination): Promise<Probe> {
    if (!copyDestinations(network.target).includes(destination)) unavailable("forbidden");
    const remote = peer(destination);
    const ticket = request.parse({ protocol: probeProtocol, origin: network.target, destination,
      release: network.release, issued: Date.now(), nonce: randomUUID() });
    const reply = await remote.send(seal(network.key, ticket), network.target === "sandbox" ? 7_000 : 18_000);
    const data = response.parse(open(remote.key, reply));
    if (data.challenge !== hash(ticket) || Math.abs(Date.now() - ticket.issued) > 30_000) unavailable();
    const sandbox = destination === "sandbox";
    if (!sandbox && (data.access !== null || data.downstream !== undefined)) unavailable();
    return { release: data.release, copy: data.copy === copyProtocol,
      access: sandbox ? data.access === accessProtocol : null,
      ...(sandbox && { downstream: data.downstream ?? null }) };
  }

  async function answer(from: ReleaseTarget, raw: unknown) {
    const query = request.safeParse(raw);
    if (!query.success) return;
    const { destination, origin, issued } = query.data;
    if (origin !== from || destination !== network.target || !copyDestinations(origin).includes(destination)
      || Math.abs(Date.now() - issued) > 30_000) unavailable("forbidden");
    const release = releaseId.parse(network.release);
    const sandbox = destination === "sandbox";
    const downstream = sandbox ? await probe("production").then(({ release, copy }) => ({ release, copy }),
      () => null) : undefined;
    return seal(network.key, { challenge: hash(query.data), release, copy: copyProtocol,
      access: sandbox && network.issue ? accessProtocol : null, downstream });
  }
  return { probe, answer };
}
