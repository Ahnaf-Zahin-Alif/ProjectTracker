import crypto from 'node:crypto';
import { cookies } from 'next/headers';

export const SESSION_COOKIE_NAME = 'now_ahnaf_session';
export const OAUTH_STATE_COOKIE_NAME = 'now_ahnaf_oauth_state';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

export interface OwnerSession {
  githubId: string;
  exp: number;
}

function getSessionSecret(): string | null {
  const s = process.env.SESSION_SECRET?.trim();
  return s && s.length >= 16 ? s : null;
}

export function getOwnerGithubId(): string | null {
  const id = process.env.OWNER_GITHUB_ID?.trim();
  return id && /^\d+$/.test(id) ? id : null;
}

export function isSecureCookieEnv(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyCronSecret(authHeader: string | null): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || !authHeader) return false;
  const expected = `Bearer ${secret}`;
  return timingSafeEqualString(authHeader, expected);
}

export function signSessionToken(githubId: string): string | null {
  const secret = getSessionSecret();
  if (!secret) return null;
  const payload: OwnerSession = {
    githubId,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): OwnerSession | null {
  if (!token) return null;
  const secret = getSessionSecret();
  const ownerId = getOwnerGithubId();
  if (!secret || !ownerId) return null;

  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (!timingSafeEqualString(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<OwnerSession>;
    if (
      typeof parsed.githubId !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    // Pin strictly to immutable numeric OWNER_GITHUB_ID (never username).
    if (!timingSafeEqualString(parsed.githubId, ownerId)) return null;
    return { githubId: parsed.githubId, exp: parsed.exp };
  } catch {
    return null;
  }
}

export async function getServerOwnerSession(): Promise<OwnerSession | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value);
}

export function buildSessionCookieOptions(maxAge = SESSION_MAX_AGE_SECONDS) {
  return {
    httpOnly: true,
    secure: isSecureCookieEnv(),
    sameSite: 'lax' as const,
    path: '/',
    maxAge
  };
}
