#!/usr/bin/env node

import crypto from 'node:crypto';
import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { InventoryClient } from './client.js';
import { createServer } from './server.js';
import { renderInstallScript } from './install.js';
import { requireApiUrl, port, deriveBaseUrl } from './config.js';

// Resolve the fail-fast API URL LAZILY (memoized) rather than at module import:
// importing this module to unit-test `extractToken` must NOT trigger the D-03
// process.exit(1) when INVENTORY_API_URL is unset. The first real /mcp request
// (or `getApiUrl()` at boot below) still fails fast for an operator who forgot
// to set it.
let _apiUrl: string | undefined;
function getApiUrl(): string {
  if (_apiUrl === undefined) {
    _apiUrl = requireApiUrl();
  }
  return _apiUrl;
}

// Track active sessions (in-memory; single-instance — see README remote deploy).
const sessions = new Map<
  string,
  { transport: StreamableHTTPServerTransport; token: string }
>();

const app = express();
app.use(express.json({ limit: '20mb' }));

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', version: '1.0.0', sessions: sessions.size });
});

// Install script (curl|bash) / browser landing page.
// Every advertised URL is derived from the REQUEST host (D-02) — never a
// hardcoded hosted endpoint. `deriveBaseUrl` host-encodes the value
// (T-18-host-reflect, config.ts) so it is safe to interpolate into both the
// served HTML and the served bash; we never re-touch raw req.headers.host.
app.get('/', (req, res) => {
  const ua = req.headers['user-agent'] || '';
  const base = deriveBaseUrl(req);
  if (ua.includes('Mozilla') && !ua.includes('curl') && !ua.includes('wget')) {
    res.type('text/html').send(`<!DOCTYPE html>
<html><head><title>Inventory MCP</title></head>
<body style="font-family:monospace;max-width:600px;margin:40px auto;padding:0 20px">
<h1>Inventory MCP Server</h1>
<p>Install with:</p>
<pre style="background:#f5f5f5;padding:12px;border-radius:6px">curl -fsSL ${base} | bash</pre>
<p>The installer supports Claude Code and Codex.</p>
<p>Or with token:</p>
<pre style="background:#f5f5f5;padding:12px;border-radius:6px">curl -fsSL ${base} | bash -s -- inv_YOUR_TOKEN</pre>
<p><a href="${base}/settings?tab=integrations">Get your API token</a></p>
</body></html>`);
    return;
  }
  res.type('text/plain').send(
    renderInstallScript({
      mcpUrl: `${base}/mcp`,
      tokenMintUrl: `${base}/settings?tab=integrations`,
    })
  );
});

// Extract the inv_ bearer from the Authorization header (inv_ only).
export function extractToken(req: { headers: { authorization?: string } }): string | null {
  const auth = req.headers.authorization;
  if (!auth) return null;
  const match = auth.match(/^Bearer\s+(inv_.+)$/);
  return match ? match[1] : null;
}

// MCP Streamable HTTP endpoint
app.all('/mcp', async (req: express.Request, res: express.Response) => {
  try {
    const token = extractToken(req);
    if (!token) {
      res
        .status(401)
        .json({ error: 'Authorization header with inv_ Bearer token required' });
      return;
    }

    const sessionId = req.headers['mcp-session-id'] as string | undefined;

    if (sessionId && sessions.has(sessionId)) {
      const entry = sessions.get(sessionId)!;
      await entry.transport.handleRequest(req, res, req.body);
      return;
    }

    if (sessionId && !sessions.has(sessionId)) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }

    // New session — fetch the token's scopes, then build a scope-gated server.
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      onsessioninitialized: (newSessionId) => {
        sessions.set(newSessionId, { transport, token });
        // Log ONLY the session-id prefix — never the token.
        process.stderr.write(`[MCP] Session created: ${newSessionId.slice(0, 8)}...\n`);
      },
    });

    transport.onclose = () => {
      const sid = transport.sessionId;
      if (sid) {
        sessions.delete(sid);
        process.stderr.write(`[MCP] Session closed: ${sid.slice(0, 8)}...\n`);
      }
    };

    const client = new InventoryClient(getApiUrl(), token);
    const me = await client.me();
    const server = createServer(client, me.data.scopes);
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[MCP] Error: ${message}\n`);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
    }
  }
});

// Session cleanup
app.delete('/mcp', async (req: express.Request, res: express.Response) => {
  const sessionId = req.headers['mcp-session-id'] as string | undefined;
  if (sessionId && sessions.has(sessionId)) {
    const entry = sessions.get(sessionId)!;
    await entry.transport.handleRequest(req, res);
    sessions.delete(sessionId);
  } else {
    res.status(404).json({ error: 'Session not found' });
  }
});

// Only bind a port when run as the entrypoint — importing this module (e.g. to
// unit-test extractToken) must NOT start the server.
const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === `file://${process.argv[1]}`;

if (isMain) {
  // Fail fast at boot (D-03) if the operator forgot INVENTORY_API_URL, before
  // we ever bind a port. The listen log keeps localhost — it is a local
  // diagnostic, not an advertised URL (advertised URLs are host-derived).
  getApiUrl();
  const PORT = port();
  app.listen(PORT, () => {
    process.stderr.write(
      `[MCP] Inventory MCP server listening on http://localhost:${PORT}\n` +
        `[MCP] MCP endpoint: http://localhost:${PORT}/mcp\n` +
        `[MCP] Health check: http://localhost:${PORT}/health\n` +
        `[MCP] Install script: http://localhost:${PORT}/\n`
    );
  });
}
