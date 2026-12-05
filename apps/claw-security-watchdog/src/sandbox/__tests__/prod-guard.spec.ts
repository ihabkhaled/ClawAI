import { describe, expect, it } from 'vitest';

import { assessProductionRisk } from '../prod-guard';
import type { HttpReplayTarget, McpToolCallReplayTarget } from '../types';

function httpTarget(overrides: Partial<HttpReplayTarget> = {}): HttpReplayTarget {
  return {
    kind: 'http-replay',
    findingId: 'finding-1',
    sandboxImage: 'clawai-watchdog-sandbox-base:latest',
    sandboxEnv: { SANDBOX_MODE: 'true' },
    request: {
      method: 'GET',
      path: '/api/widgets?id=1',
      host: 'localhost',
      headers: {},
      body: null,
    },
    ...overrides,
  };
}

describe('assessProductionRisk', () => {
  it('allows a target aimed at localhost with a sandbox image and disposable env', () => {
    const result = assessProductionRisk(httpTarget());
    expect(result).toEqual({ isProductionLike: false });
  });

  it('flags a host matching a known production fragment', () => {
    const result = assessProductionRisk(
      httpTarget({ request: { ...httpTarget().request, host: 'api.clawai.com' } }),
    );
    expect(result.isProductionLike).toBe(true);
    expect(result.reason).toContain('api.clawai.com');
  });

  it('flags a public IPv4 host as production-like', () => {
    const result = assessProductionRisk(
      httpTarget({ request: { ...httpTarget().request, host: '8.8.8.8' } }),
    );
    expect(result.isProductionLike).toBe(true);
    expect(result.reason).toContain('public IP');
  });

  it('allows private-range IPv4 hosts (the sandbox network it controls)', () => {
    const result = assessProductionRisk(
      httpTarget({ request: { ...httpTarget().request, host: '172.20.0.5' } }),
    );
    expect(result.isProductionLike).toBe(false);
  });

  it('flags a sandbox image that is secretly the real production image', () => {
    const result = assessProductionRisk(
      httpTarget({ sandboxImage: 'registry.internal/clawai-chat-service:latest' }),
    );
    expect(result.isProductionLike).toBe(true);
    expect(result.reason).toContain('sandboxImage');
  });

  it('allows an image whose name happens to mention a prod fragment but is tagged as a sandbox build', () => {
    const result = assessProductionRisk(
      httpTarget({ sandboxImage: 'registry.internal/clawai-chat-service-sandbox:latest' }),
    );
    expect(result.isProductionLike).toBe(false);
  });

  it('flags a real secret-shaped API key in sandboxEnv', () => {
    const result = assessProductionRisk(
      httpTarget({ sandboxEnv: { OPENAI_API_KEY: 'sk-live-abcdefghijklmnopqrstuvwx' } }),
    );
    expect(result.isProductionLike).toBe(true);
    expect(result.reason).toContain('sandboxEnv["OPENAI_API_KEY"]');
  });

  it('flags a live database connection string with embedded credentials', () => {
    const result = assessProductionRisk(
      httpTarget({
        sandboxEnv: { DATABASE_URL: 'postgres://realuser:realpassword@db.internal:5432/app' },
      }),
    );
    expect(result.isProductionLike).toBe(true);
  });

  it('never flags not-reproducible targets (they are never run)', () => {
    const result = assessProductionRisk({
      kind: 'not-reproducible',
      findingId: 'finding-2',
      reason: 'auth-failure bursts are not safely reproducible',
    });
    expect(result).toEqual({ isProductionLike: false });
  });

  it('checks the mcp target host field, not the http request host', () => {
    const mcpTarget: McpToolCallReplayTarget = {
      kind: 'mcp-tool-call-replay',
      findingId: 'finding-3',
      host: 'mcp.clawai.net',
      sandboxImage: 'clawai-watchdog-sandbox-base:latest',
      sandboxEnv: {},
      toolName: 'read_file',
      sanitizedArgs: { path: '/etc/passwd' },
    };
    const result = assessProductionRisk(mcpTarget);
    expect(result.isProductionLike).toBe(true);
    expect(result.reason).toContain('mcp.clawai.net');
  });
});
