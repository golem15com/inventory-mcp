import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
// Node16 ESM: import the not-yet-built module with the .js extension (Pitfall 4).
// This spec goes RED now (./config.js does not exist yet) and turns GREEN when
// Plan 18-02 lands src/config.ts. It pins the D-02 / D-03 contracts.
import { requireApiUrl, port, deriveBaseUrl } from './config.js';

// Mirror the src/http.spec.ts pure-fn idiom: hand-build a minimal request, no listener.
function req(
  headers: Record<string, string | string[] | undefined> = {},
  protocol?: string
) {
  return { headers, protocol };
}

describe('requireApiUrl (D-03 fail-fast, no hosted default)', () => {
  const ORIGINAL = process.env.INVENTORY_API_URL;

  beforeEach(() => {
    // Save+restore is handled in afterEach; start each case from a clean slate
    // so cases never leak env into one another (T-18-tests-env-leak).
    delete process.env.INVENTORY_API_URL;
  });

  afterEach(() => {
    if (ORIGINAL === undefined) {
      delete process.env.INVENTORY_API_URL;
    } else {
      process.env.INVENTORY_API_URL = ORIGINAL;
    }
    vi.restoreAllMocks();
  });

  function spyExitAndErr() {
    // Stub process.exit so it THROWS — lets the test assert it was called
    // without actually killing the test runner.
    const exit = vi
      .spyOn(process, 'exit')
      .mockImplementation(((code?: number) => {
        throw new Error(`process.exit:${code}`);
      }) as never);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const stderr = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    return { exit, err, stderr };
  }

  function capturedMessage(
    err: ReturnType<typeof vi.spyOn>,
    stderr: ReturnType<typeof vi.spyOn>
  ): string {
    // The fail-fast diagnostic must go to stderr (NEVER stdout — stdio JSON-RPC
    // owns stdout, Pitfall 5). Accept either console.error or process.stderr.write.
    const fromErr = err.mock.calls.map((c) => c.join(' ')).join('\n');
    const fromStderr = stderr.mock.calls.map((c) => String(c[0])).join('\n');
    return fromErr + '\n' + fromStderr;
  }

  it('exits 1 with an actionable stderr message when unset (names BOTH topology examples)', () => {
    const { exit, err, stderr } = spyExitAndErr();
    expect(() => requireApiUrl()).toThrow(/process\.exit:1/);
    expect(exit).toHaveBeenCalledWith(1);
    const msg = capturedMessage(err, stderr);
    // D-03: the message must name both topology shapes so the user knows the fix.
    expect(msg).toContain('http://localhost:8088');
    expect(msg).toContain('https://api.yourdomain');
  });

  it('exits 1 when set to an empty string', () => {
    process.env.INVENTORY_API_URL = '';
    const { exit } = spyExitAndErr();
    expect(() => requireApiUrl()).toThrow(/process\.exit:1/);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('exits 1 when set to whitespace only', () => {
    process.env.INVENTORY_API_URL = '   ';
    const { exit } = spyExitAndErr();
    expect(() => requireApiUrl()).toThrow(/process\.exit:1/);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('returns the value with the trailing slash trimmed (mirrors client.ts:28)', () => {
    process.env.INVENTORY_API_URL = 'https://api.example.com/';
    expect(requireApiUrl()).toBe('https://api.example.com');
  });

  it('returns a no-slash value unchanged', () => {
    process.env.INVENTORY_API_URL = 'http://localhost:8088';
    expect(requireApiUrl()).toBe('http://localhost:8088');
  });
});

describe('port (default 3100)', () => {
  const ORIGINAL = process.env.INVENTORY_MCP_PORT;

  beforeEach(() => {
    delete process.env.INVENTORY_MCP_PORT;
  });

  afterEach(() => {
    if (ORIGINAL === undefined) {
      delete process.env.INVENTORY_MCP_PORT;
    } else {
      process.env.INVENTORY_MCP_PORT = ORIGINAL;
    }
  });

  it('defaults to 3100 when unset', () => {
    expect(port()).toBe(3100);
  });

  it('honors INVENTORY_MCP_PORT when set', () => {
    process.env.INVENTORY_MCP_PORT = '4000';
    expect(port()).toBe(4000);
  });
});

describe('deriveBaseUrl (D-02 host derivation)', () => {
  it('derives http://<host> from the raw Host header', () => {
    expect(deriveBaseUrl(req({ host: '192.168.1.10:3100' }))).toBe(
      'http://192.168.1.10:3100'
    );
  });

  it('honors X-Forwarded-Proto + X-Forwarded-Host (proxy headers win over Host)', () => {
    expect(
      deriveBaseUrl(
        req({
          host: 'internal:3100',
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'mcp.example.com',
        })
      )
    ).toBe('https://mcp.example.com');
  });

  it('falls back to http://localhost with no headers at all (safe default)', () => {
    expect(deriveBaseUrl(req())).toBe('http://localhost');
  });

  // SECURITY — T-18-host-reflect. The derived value is reflected into both a served
  // HTML page (browser branch) and a served bash script (curl branch). A Host header
  // carrying an HTML/shell metacharacter MUST NOT pass through verbatim. The contract
  // pinned here is encode-or-reject: a host that is not URL-safe falls back to
  // 'localhost', so the returned value is never the attacker string.
  it('does not reflect an HTML metacharacter host verbatim (sanitize/reject to localhost)', () => {
    const out = deriveBaseUrl(req({ host: 'evil"><script>alert(1)</script>' }));
    expect(out).not.toContain('<script>');
    expect(out).not.toContain('"');
    expect(out).not.toContain('<');
    expect(out).not.toContain('>');
    expect(out).toBe('http://localhost');
  });

  it('does not reflect a shell metacharacter host verbatim (sanitize/reject to localhost)', () => {
    const out = deriveBaseUrl(req({ host: 'evil$(whoami)`id`;rm -rf' }));
    expect(out).not.toContain('$(');
    expect(out).not.toContain('`');
    expect(out).not.toContain(';');
    expect(out).not.toContain(' ');
    expect(out).toBe('http://localhost');
  });

  it('restricts the host to a URL-safe charset (alnum, dot, hyphen, colon)', () => {
    const out = deriveBaseUrl(req({ host: 'host_with#bad%chars' }));
    // Whatever the chosen sanitization (encode/strip/reject), the host portion of
    // the returned URL must contain only URL-safe host characters.
    const host = out.replace(/^https?:\/\//, '');
    expect(host).toMatch(/^[A-Za-z0-9.\-:]+$/);
  });
});
