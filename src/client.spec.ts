import { describe, it, expect } from 'vitest';
import { InventoryClient, type FetchImpl } from './client.js';

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function makeClient(token = 'inv_abc123') {
  const calls: Captured[] = [];
  const fetchImpl: FetchImpl = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body });
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: { scopes: ['read'], user_id: 1, name: 'tok' } }),
    };
  };
  return { client: new InventoryClient('https://whereiput.it', token, fetchImpl), calls };
}

describe('InventoryClient bearer forwarding', () => {
  it('forwards Authorization: Bearer inv_… on every request', async () => {
    const { client, calls } = makeClient('inv_secret');
    await client.me();
    expect(calls[0].headers.Authorization).toBe('Bearer inv_secret');
  });

  it('never puts the token in the URL', async () => {
    const { client, calls } = makeClient('inv_secret');
    await client.me();
    await client.searchItems({ q: 'cable' });
    await client.getItem(7);
    for (const call of calls) {
      expect(call.url).not.toContain('inv_secret');
      expect(call.url).not.toContain('Bearer');
    }
  });

  it('targets the /api/v1/inventory token group', async () => {
    const { client, calls } = makeClient();
    await client.me();
    expect(calls[0].url).toBe('https://whereiput.it/api/v1/inventory/me');
  });

  it('builds the create_item path from the location id, token stays in the header', async () => {
    const { client, calls } = makeClient('inv_xyz');
    await client.createItem(42, { name: 'HDMI cable' });
    const call = calls[0];
    expect(call.method).toBe('POST');
    expect(call.url).toBe('https://whereiput.it/api/v1/inventory/locations/42/items');
    expect(call.url).not.toContain('inv_xyz');
    expect(call.headers.Authorization).toBe('Bearer inv_xyz');
  });

  it('folds the Inventory {error,errors} envelope into the thrown message', async () => {
    const fetchImpl: FetchImpl = async () => ({
      ok: false,
      status: 422,
      json: async () => ({ error: 'Validation failed', errors: { name: ['required'] } }),
    });
    const client = new InventoryClient('https://whereiput.it', 'inv_t', fetchImpl);
    await expect(client.createArea({})).rejects.toThrow(/Validation failed.*name/);
  });
});
