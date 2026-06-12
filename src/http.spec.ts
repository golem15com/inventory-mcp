import { describe, it, expect } from 'vitest';
import { extractToken } from './http.js';

function req(authorization?: string) {
  return { headers: authorization ? { authorization } : {} };
}

describe('extractToken (inv_ only)', () => {
  it('accepts a Bearer inv_ token and returns the raw secret', () => {
    expect(extractToken(req('Bearer inv_abc123'))).toBe('inv_abc123');
  });

  it('rejects a non-inv_ bearer (e.g. a JWT)', () => {
    expect(extractToken(req('Bearer eyJhbGciOiJIUzI1NiIsIn...'))).toBeNull();
  });

  it('rejects a wave_ or g15_ prefixed bearer', () => {
    expect(extractToken(req('Bearer wave_abc'))).toBeNull();
    expect(extractToken(req('Bearer g15_abc'))).toBeNull();
  });

  it('rejects a missing Authorization header', () => {
    expect(extractToken(req())).toBeNull();
  });

  it('rejects a malformed header without the Bearer scheme', () => {
    expect(extractToken(req('inv_abc123'))).toBeNull();
  });
});
