import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InventoryMutation } from '@pizzaos/domain';
import { createIndividualApi, IndividualApiError } from '../composition/api/individual-api';

const mutation: InventoryMutation = { updates: [{ ingredientId: 'farina', changes: { stock: { expected: 10, value: 12 } } }], creations: [] };
function fixture() {
  const fetcher = vi.fn<typeof fetch>(); vi.stubGlobal('fetch', fetcher);
  return { fetcher, api: createIndividualApi() };
}
async function failure(promise: Promise<unknown>): Promise<IndividualApiError> {
  try { await promise; throw new Error('Expected request rejection'); }
  catch (error) { expect(error).toBeInstanceOf(IndividualApiError); return error as IndividualApiError; }
}
function expectNeutral(error: IndividualApiError) {
  expect(error.message).toBe('Il servizio non è disponibile. Riprova tra poco.');
  expect(error.message).not.toMatch(/Failed to fetch|Unexpected token|internal provider diagnostic/i);
}
afterEach(() => vi.unstubAllGlobals());

describe('Inventory HTTP mutation uncertainty public contract', () => {
  it('marks a transport TypeError uncertain and never automatically repeats a mutation', async () => {
    const f = fixture(); f.fetcher.mockRejectedValue(new TypeError('Failed to fetch'));
    const error = await failure(f.api.saveInventory('roma', mutation)); expect(error.uncertain).toBe(true); expectNeutral(error);
    expect(f.fetcher).toHaveBeenCalledTimes(1); expect(f.fetcher.mock.calls[0][1]?.method).toBe('PUT');
  });
  it.each([500, 502, 503])('HTTP %s leaves the mutation outcome uncertain with status', async status => {
    const f = fixture(); f.fetcher.mockResolvedValue(Response.json({ code: 'internal_error', message: 'internal provider diagnostic' }, { status }));
    const error = await failure(f.api.saveInventory('roma', mutation)); expect(error).toMatchObject({ uncertain: true, status }); expectNeutral(error); expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
  it('an unreadable HTTP200 response cannot be reported as a definitely failed write', async () => {
    const f = fixture(); f.fetcher.mockResolvedValue(new Response('{bad-json', { status: 200, headers: { 'content-type': 'application/json' } }));
    const error = await failure(f.api.saveInventory('roma', mutation)); expect(error.uncertain).toBe(true); expectNeutral(error); expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
  it('a broken response stream after HTTP200 is uncertain', async () => {
    const f = fixture(); const response = new Response('{}', { status: 200 }); vi.spyOn(response, 'json').mockRejectedValue(new TypeError('Failed to fetch')); f.fetcher.mockResolvedValue(response);
    const error = await failure(f.api.saveInventory('roma', mutation)); expect(error.uncertain).toBe(true); expectNeutral(error); expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
  it('retains the known conflict code/message/status without marking its result uncertain', async () => {
    const f = fixture(); const message = 'La scorta è cambiata.'; f.fetcher.mockResolvedValue(Response.json({ code: 'revision_conflict', message }, { status: 409 }));
    const error = await failure(f.api.saveInventory('roma', mutation)); expect(error).toMatchObject({ code: 'revision_conflict', message, status: 409, uncertain: false }); expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
  it.each([400, 401, 403, 404])('retains a known HTTP%s failure without mutation uncertainty', async status => {
    const f = fixture(); f.fetcher.mockResolvedValue(Response.json({ code: 'invalid_input', message: 'Richiesta non valida.' }, { status }));
    const error = await failure(f.api.saveInventory('roma', mutation)); expect(error).toMatchObject({ status, uncertain: false }); expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
  it('a failed catalog GET is not an uncertain committed mutation and never retries', async () => {
    const f = fixture(); f.fetcher.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(f.api.catalog('roma')).rejects.not.toMatchObject({ uncertain: true }); expect(f.fetcher).toHaveBeenCalledTimes(1);
    const [url, options] = f.fetcher.mock.calls[0]; expect(url).toBe('/api/pilot/v1/pilot/stores/roma'); expect(options?.method ?? 'GET').toBe('GET');
  });
});
