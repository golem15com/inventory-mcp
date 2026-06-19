#!/usr/bin/env node

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { InventoryClient } from './client.js';
import { createServer } from './server.js';
import { requireApiUrl } from './config.js';

const API_URL = requireApiUrl();
const API_TOKEN = process.env.INVENTORY_API_TOKEN || '';

if (!API_TOKEN) {
  console.error('INVENTORY_API_TOKEN environment variable is required');
  process.exit(1);
}

const client = new InventoryClient(API_URL, API_TOKEN);
// Fetch the token's scopes so stdio has the SAME scope-gated tool visibility
// as the HTTP transport (a read-only token never sees write/ai tools).
const me = await client.me();
const server = createServer(client, me.data.scopes);
const transport = new StdioServerTransport();
await server.connect(transport);
