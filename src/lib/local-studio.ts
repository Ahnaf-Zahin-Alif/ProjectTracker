/**
 * Local-only Studio guard.
 *
 * Returns true ONLY outside Vercel, when running in dev mode (or explicit LOCAL_STUDIO=1),
 * so public guest deployments never expose /studio or mutating /api/studio/* routes.
 */
export function isLocalStudioEnabled(): boolean {
  if (process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV)) {
    return false;
  }
  return process.env.NODE_ENV !== 'production' || process.env.LOCAL_STUDIO === '1';
}

export function isLocalStudioRequest(hostHeader: string | null | undefined): boolean {
  if (!isLocalStudioEnabled() || !hostHeader) {
    return false;
  }
  const normalized = hostHeader.trim().toLowerCase();
  const hostname = normalized.startsWith('[')
    ? normalized.slice(0, normalized.indexOf(']') + 1)
    : (normalized.split(':')[0] ?? '');

  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
}
