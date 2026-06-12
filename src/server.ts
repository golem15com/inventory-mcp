import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { InventoryClient } from './client.js';

/**
 * Scope-gated tool factory. Tool visibility is gated by the token's scopes
 * (fetched via client.me() by the transport) — a read-only token never sees
 * write/ai tools. This is defense-in-depth/UX only; the Inventory API's 403 is
 * the authoritative boundary.
 *
 * Tool descriptions are STATIC factual `verb_noun` one-liners with NO imperative
 * second-person text (auto-injected tool text is a prompt-injection surface).
 * Any guided multi-step flow lives in a user-invoked prompt, never a tool.
 */
export function createServer(client: InventoryClient, scopes: string[]): McpServer {
  const server = new McpServer({ name: 'inventory', version: '1.0.0' });
  const has = (s: string) => scopes.includes(s);

  const text = (result: unknown) => ({
    content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
  });

  if (has('read')) {
    server.tool('list_areas', 'Areas the token can access', {}, async () =>
      text(await client.listAreas())
    );

    server.tool(
      'get_area',
      'Details of one area',
      { area_id: z.number().int().describe('Area id') },
      async ({ area_id }) => text(await client.getArea(area_id))
    );

    server.tool(
      'list_locations',
      'Locations within an area',
      { area_id: z.number().int().describe('Area id') },
      async ({ area_id }) => text(await client.listLocations(area_id))
    );

    server.tool(
      'get_location',
      'Details of one location',
      { location_id: z.number().int().describe('Location id') },
      async ({ location_id }) => text(await client.getLocation(location_id))
    );

    server.tool(
      'search_items',
      'Item search across accessible areas',
      {
        q: z.string().describe('Search query'),
        area_id: z.number().int().optional().describe('Filter by area id'),
        location_id: z.number().int().optional().describe('Filter by location id'),
        category_id: z.number().int().optional().describe('Filter by category id'),
        page: z.number().int().optional().describe('Page number'),
      },
      async ({ q, ...filters }) => {
        const params: Record<string, string> = { q };
        for (const [key, value] of Object.entries(filters)) {
          if (value !== undefined) params[key] = String(value);
        }
        return text(await client.searchItems(params));
      }
    );

    server.tool(
      'get_item',
      'Details of one item',
      { item_id: z.number().int().describe('Item id') },
      async ({ item_id }) => text(await client.getItem(item_id))
    );
  }

  if (has('write')) {
    server.tool(
      'create_area',
      'Area creation',
      { name: z.string(), description: z.string().optional() },
      async (args) => text(await client.createArea(args))
    );

    server.tool(
      'update_area',
      'Area update',
      {
        area_id: z.number().int(),
        name: z.string().optional(),
        description: z.string().optional(),
      },
      async ({ area_id, ...data }) => text(await client.updateArea(area_id, data))
    );

    server.tool(
      'delete_area',
      'Area deletion',
      { area_id: z.number().int() },
      async ({ area_id }) => text(await client.deleteArea(area_id))
    );

    server.tool(
      'create_location',
      'Location creation within an area',
      { area_id: z.number().int(), name: z.string(), description: z.string().optional() },
      async ({ area_id, ...data }) => text(await client.createLocation(area_id, data))
    );

    server.tool(
      'update_location',
      'Location update',
      {
        location_id: z.number().int(),
        name: z.string().optional(),
        description: z.string().optional(),
      },
      async ({ location_id, ...data }) => text(await client.updateLocation(location_id, data))
    );

    server.tool(
      'delete_location',
      'Location deletion',
      { location_id: z.number().int() },
      async ({ location_id }) => text(await client.deleteLocation(location_id))
    );

    server.tool(
      'create_item',
      'Item creation within a location',
      {
        location_id: z.number().int(),
        name: z.string(),
        description: z.string().optional(),
        quantity: z.number().int().optional(),
        item_category_id: z.number().int().optional(),
        tags: z.array(z.string()).optional(),
      },
      async ({ location_id, ...data }) => text(await client.createItem(location_id, data))
    );

    server.tool(
      'update_item',
      'Item update',
      {
        item_id: z.number().int(),
        name: z.string().optional(),
        description: z.string().optional(),
        quantity: z.number().int().optional(),
        location_id: z.number().int().optional(),
        item_category_id: z.number().int().optional(),
        tags: z.array(z.string()).optional(),
      },
      async ({ item_id, ...data }) => text(await client.updateItem(item_id, data))
    );

    server.tool(
      'delete_item',
      'Item deletion',
      { item_id: z.number().int() },
      async ({ item_id }) => text(await client.deleteItem(item_id))
    );

    server.tool(
      'create_category',
      'Category creation in the shared pool',
      { name: z.string() },
      async (args) => text(await client.createCategory(args))
    );

    server.tool(
      'create_tag',
      'Tag creation in the shared pool',
      { name: z.string() },
      async (args) => text(await client.createTag(args))
    );
  }

  if (has('ai')) {
    server.tool(
      'recognize_photo',
      'AI item recognition from a photo (returns editable suggestions, writes nothing)',
      {
        image_base64: z.string().describe('Base64-encoded image bytes'),
        mime: z.string().describe('Image MIME type, e.g. image/jpeg'),
        area_id: z.number().int().describe('Area id for category-hint scoping'),
      },
      async (args) => text(await client.recognize(args))
    );

    server.tool(
      'save_recognized',
      'Bulk item save into a location (transactional)',
      {
        location_id: z.number().int().describe('Target location id'),
        items: z
          .array(z.record(z.unknown()))
          .describe('Confirmed items to create'),
      },
      async ({ location_id, items }) => text(await client.saveRecognized(location_id, items))
    );
  }

  // User-invoked guided flow for the recognize -> review -> save sequence.
  // Guided imperative text belongs HERE (a prompt), never in a tool description.
  server.registerPrompt(
    'catalog_from_photo',
    {
      title: 'Catalog items from a photo',
      description: 'Guided recognize, review, and bulk-save of items from a photo',
      argsSchema: {
        area_id: z.string().describe('Area id to catalog into'),
        location_id: z.string().describe('Location id to save items into'),
      },
    },
    ({ area_id, location_id }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text:
              `Catalog items from a photo for area ${area_id}, location ${location_id}.\n` +
              `1. Call recognize_photo with the image to get editable suggestions.\n` +
              `2. Review the suggestions with me and adjust names, quantities, and categories.\n` +
              `3. Once confirmed, call save_recognized with the final items list.`,
          },
        },
      ],
    })
  );

  return server;
}
