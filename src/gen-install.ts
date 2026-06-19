#!/usr/bin/env node

/**
 * Build step: write the static, host-agnostic `install.sh` at the repo root
 * from `renderInstallScript`. Regenerated on EVERY `npm run build` so the
 * on-disk installer can never drift from the served `/`-route script — they
 * share the single `renderInstallScript` source of truth (Pitfall 2 / D-01).
 *
 * The embedded URLs are CLEARLY-PLACEHOLDER tokens, not a hosted default: the
 * installer prompts for the real token, client target, and Inventory API URL
 * at run time and the MCP endpoint host is supplied by the self-hoster. No
 * `mcp.whereiput.it` / `api.whereiput.it` literal is embedded (D-07).
 */

import { writeFileSync } from 'node:fs';
import { renderInstallScript } from './install.js';

const body = renderInstallScript({
  // Placeholder host the self-hoster overrides — the installer never assumes a
  // hosted MCP endpoint. Replace YOUR_MCP_HOST with where you run the HTTP
  // transport (e.g. the LAN box / droplet, default port 3100).
  mcpUrl: 'http://YOUR_MCP_HOST:3100/mcp',
  // Placeholder apex — mint your inv_ token on YOUR OWN Inventory instance.
  tokenMintUrl: 'YOUR_WHEREIPUT_APEX/settings?tab=integrations',
});

// dist/gen-install.js → ../install.sh = repo root (tsconfig rootDir: ./src).
const target = new URL('../install.sh', import.meta.url);
writeFileSync(target, body, { mode: 0o755 });

process.stderr.write(`[gen-install] wrote ${target.pathname}\n`);
