import { describe, it, expect } from 'vitest';
// Node16 ESM: import the not-yet-exported function with the .js extension (Pitfall 4).
// This spec goes RED now (renderInstallScript is not exported from install.ts yet)
// and turns GREEN when Plan 18-03 parametrizes the INSTALL_SCRIPT constant. It pins
// the D-01 / D-02 host-injection + D-07 no-hosted-literal contracts.
import { renderInstallScript } from './install.js';

describe('renderInstallScript (D-02 host injection)', () => {
  const opts = {
    mcpUrl: 'http://192.168.1.10:3100/mcp',
    tokenMintUrl: 'http://localhost:8088/settings?tab=integrations',
  };

  it('injects the provided mcpUrl into MCP_URL', () => {
    const out = renderInstallScript(opts);
    expect(out).toContain('MCP_URL="http://192.168.1.10:3100/mcp"');
  });

  it('injects the provided tokenMintUrl', () => {
    const out = renderInstallScript(opts);
    expect(out).toContain('http://localhost:8088/settings?tab=integrations');
  });

  it('preserves the install-logic markers (proves it was parametrized, not rewritten)', () => {
    const out = renderInstallScript(opts);
    // Idempotent managed shell-profile block markers (persist_codex_token).
    expect(out).toContain('# >>> inventory mcp >>>');
    // inv_ token gating.
    expect(out).toContain('=~ ^inv_');
    // claude/codex wiring.
    expect(out).toContain('claude mcp add');
  });
});

describe('renderInstallScript (D-07 no hosted literal)', () => {
  it('does not emit the hosted mcp.whereiput.it endpoint for the injected host', () => {
    const out = renderInstallScript({
      mcpUrl: 'http://192.168.1.10:3100/mcp',
      tokenMintUrl: 'http://localhost:8088/settings?tab=integrations',
    });
    expect(out).not.toContain('mcp.whereiput.it');
    expect(out).not.toContain('whereiput.it/settings');
  });

  it('does not emit either hosted literal for an arbitrary host (D-07 guard)', () => {
    const out = renderInstallScript({
      mcpUrl: 'https://mcp.someoneselse.example/mcp',
      tokenMintUrl: 'https://app.someoneselse.example/settings?tab=integrations',
    });
    expect(out).not.toContain('mcp.whereiput.it');
    expect(out).not.toContain('api.whereiput.it');
  });
});
