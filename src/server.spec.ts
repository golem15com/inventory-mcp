import { describe, it, expect } from 'vitest';
import { createServer } from './server.js';
import { InventoryClient } from './client.js';

// A stub client — createServer only wires tool handlers; we never call them here.
const client = new InventoryClient('https://whereiput.it', 'inv_test', async () => ({
  ok: true,
  status: 200,
  json: async () => ({}),
}));

function toolNames(scopes: string[]): string[] {
  const server = createServer(client, scopes);
  // The McpServer keeps registered tools in a private registry; read it defensively.
  const reg = (server as unknown as {
    _registeredTools?: Record<string, unknown>;
  })._registeredTools;
  return reg ? Object.keys(reg) : [];
}

describe('createServer scope-gated tool visibility', () => {
  it('read-only token registers read tools and NO write/ai tools', () => {
    const names = toolNames(['read']);
    expect(names).toContain('search_items');
    expect(names).toContain('list_areas');
    expect(names).not.toContain('create_item');
    expect(names).not.toContain('create_area');
    expect(names).not.toContain('recognize_photo');
    expect(names).not.toContain('save_recognized');
  });

  it('write scope adds the write tools', () => {
    const names = toolNames(['read', 'write']);
    expect(names).toContain('create_item');
    expect(names).toContain('create_area');
    expect(names).toContain('create_category');
    expect(names).not.toContain('recognize_photo');
  });

  it('full scope set registers read, write, and ai tools', () => {
    const names = toolNames(['read', 'write', 'ai']);
    expect(names).toContain('search_items');
    expect(names).toContain('create_item');
    expect(names).toContain('recognize_photo');
    expect(names).toContain('save_recognized');
  });

  it('empty scopes register no read/write/ai tools', () => {
    const names = toolNames([]);
    expect(names).not.toContain('search_items');
    expect(names).not.toContain('create_item');
    expect(names).not.toContain('recognize_photo');
  });
});
