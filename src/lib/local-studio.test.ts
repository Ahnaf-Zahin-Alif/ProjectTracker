import { afterEach, describe, expect, it, vi } from 'vitest';
import { isLocalStudioEnabled, isLocalStudioRequest } from './local-studio';

describe('local-studio guard', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('always returns false on Vercel even with forged loopback Host header', () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('NODE_ENV', 'development');
    expect(isLocalStudioEnabled()).toBe(false);
    expect(isLocalStudioRequest('127.0.0.1:3000')).toBe(false);
    expect(isLocalStudioRequest('localhost:3000')).toBe(false);
  });

  it('returns false in production unless LOCAL_STUDIO=1 is explicitly set', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('LOCAL_STUDIO', '');
    expect(isLocalStudioEnabled()).toBe(false);
    expect(isLocalStudioRequest('127.0.0.1:3000')).toBe(false);

    vi.stubEnv('LOCAL_STUDIO', '1');
    expect(isLocalStudioEnabled()).toBe(true);
    expect(isLocalStudioRequest('127.0.0.1:3000')).toBe(true);
  });

  it('allows only loopback hosts in local dev mode', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('NODE_ENV', 'development');
    expect(isLocalStudioRequest('127.0.0.1:3000')).toBe(true);
    expect(isLocalStudioRequest('localhost:3000')).toBe(true);
    expect(isLocalStudioRequest('[::1]:3000')).toBe(true);
    expect(isLocalStudioRequest('project-tracker-ten-fawn.vercel.app')).toBe(false);
    expect(isLocalStudioRequest('127.0.0.1.evil.com')).toBe(false);
    expect(isLocalStudioRequest(null)).toBe(false);
  });
});
