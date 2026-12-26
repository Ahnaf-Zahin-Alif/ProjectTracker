import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  OAUTH_STATE_COOKIE_NAME,
  buildSessionCookieOptions,
  getOwnerGithubId
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const clientId = process.env.GITHUB_CLIENT_ID?.trim();
  const ownerId = getOwnerGithubId();
  if (!clientId || !ownerId) {
    return NextResponse.json(
      { error: 'GitHub OAuth is not configured on this server.' },
      { status: 503 }
    );
  }

  const origin = process.env.APP_ORIGIN?.trim() || new URL(request.url).origin;
  const redirectUri = `${origin}/api/auth/github/callback`;
  const state = crypto.randomBytes(24).toString('base64url');

  const authorizeUrl = new URL('https://github.com/login/oauth/authorize');
  authorizeUrl.searchParams.set('client_id', clientId);
  authorizeUrl.searchParams.set('redirect_uri', redirectUri);
  authorizeUrl.searchParams.set('state', state);
  authorizeUrl.searchParams.set('scope', 'read:user');

  const response = NextResponse.redirect(authorizeUrl);
  response.cookies.set(OAUTH_STATE_COOKIE_NAME, state, buildSessionCookieOptions(600));
  return response;
}
