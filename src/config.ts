/**
 * Centralized env reading + URL derivation, shared by BOTH transports
 * (stdio + http). Pure and dependency-free (no Express, no client) so it is
 * unit-testable exactly like the existing `extractToken` — see config.spec.ts.
 *
 * Three exports:
 *   - requireApiUrl(): D-03 fail-fast. No hosted default. Trailing slash trimmed.
 *   - port():          INVENTORY_MCP_PORT || 3100.
 *   - deriveBaseUrl(): D-02 host derivation honoring X-Forwarded-*, localhost
 *                      fallback, and host metacharacter sanitization
 *                      (T-18-host-reflect) before the value can be reflected
 *                      into served HTML or a served bash script.
 */

/**
 * Read the operator's OWN Inventory API host. No silent hosted fallback
 * (D-03 / Pitfall 3 — never reintroduce a hosted default URL).
 *
 * On failure logs via console.error (stderr ONLY — Pitfall 5: stdout is the
 * stdio JSON-RPC stream) and exits non-zero. On success returns the URL with
 * any trailing slash trimmed (mirrors client.ts:28).
 */
export function requireApiUrl(): string {
  const url = process.env.INVENTORY_API_URL;
  if (!url || url.trim() === '') {
    console.error(
      'INVENTORY_API_URL is required. Set it to your Inventory API host, e.g.\n' +
        '  single-origin: INVENTORY_API_URL=http://localhost:8088\n' +
        '  split api host: INVENTORY_API_URL=https://api.yourdomain'
    );
    process.exit(1);
  }
  return url.replace(/\/+$/, '');
}

/** HTTP transport listen port. Default 3100 (D-02 / RESEARCH). */
export function port(): number {
  return parseInt(process.env.INVENTORY_MCP_PORT || '3100', 10);
}

/**
 * Collapse a comma-list / array header value to its first entry
 * (RESEARCH Pattern 3 — X-Forwarded-* may arrive as `a, b` or `[a, b]`).
 */
function first(v: string | string[] | undefined): string | undefined {
  if (Array.isArray(v)) return v[0];
  if (typeof v === 'string') return v.split(',')[0]?.trim();
  return undefined;
}

/**
 * Derive the install URL the HTTP transport should advertise, from the
 * incoming request (D-02 — never a hardcoded hosted MCP domain). X-Forwarded-*
 * (operator's own reverse proxy) win over the raw Host; everything defaults to
 * http://localhost.
 *
 * SECURITY (T-18-host-reflect): the returned value is reflected into both a
 * served HTML page (browser branch) and a served bash script (curl branch).
 * Before returning, the host is restricted to a URL-safe charset
 * [A-Za-z0-9.\-:\[\]] (hostnames, ports, IPv6 brackets) and the proto is
 * clamped to http/https, so the host can never carry `"`, `<`, `>`, `$`, `(`,
 * backticks, `;`, `|`, or whitespace into the served output. A host that
 * sanitizes to empty falls back to `localhost`.
 */
export function deriveBaseUrl(req: {
  headers: Record<string, string | string[] | undefined>;
  protocol?: string;
}): string {
  const rawProto =
    first(req.headers['x-forwarded-proto']) || req.protocol || 'http';
  // Clamp the proto: anything other than https → http.
  const proto = rawProto === 'https' ? 'https' : 'http';

  const rawHost =
    first(req.headers['x-forwarded-host']) ||
    first(req.headers['host']) ||
    'localhost';
  // Encode-or-REJECT (T-18-host-reflect): a host is accepted only if EVERY
  // character is URL-safe (alnum, dot, hyphen, colon, IPv6 brackets). If it
  // carries ANY metacharacter (`"`, `<`, `>`, `$`, `(`, backtick, `;`, `|`,
  // `#`, `%`, whitespace, …) the whole value is rejected and falls back to
  // `localhost` — never a partially-stripped attacker string in the output.
  const safeHost = /^[A-Za-z0-9.\-:[\]]+$/.test(rawHost) ? rawHost : 'localhost';

  return `${proto}://${safeHost}`;
}
