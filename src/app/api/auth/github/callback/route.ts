import { NextRequest, NextResponse } from 'next/server';
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  buildSessionCookieOptions,
  getOwnerGithubId,
  signSessionToken,
  timingSafeEqualString
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function clearOauthState(response: NextResponse): NextResponse {
  response.cookies.set(OAUTH_STATE_COOKIE_NAME, '', buildSessionCookieOptions(0));
  return response;
}

export async function GET(request: NextRequest) {
  const clientId = process.env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = process.env.GITHUB_CLIENT_SECRET?.trim();
  const ownerId = getOwnerGithubId();
  if (!clientId || !clientSecret || !ownerId) {
    return clearOauthState(NextResponse.json({ error: 'OAuth not configured' }, { status: 503 }));
  }

  const code = request.nextUrl.searchParams.get('code');
  const state = request.nextUrl.searchParams.get('state');
  const storedState = request.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;

  if (!code || !state || !storedState || !timingSafeEqualString(state, storedState)) {
    return clearOauthState(NextResponse.json({ error: 'Invalid OAuth state' }, { status: 400 }));
  }

  const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code
    })
  });

  if (!tokenRes.ok) {
    return clearOauthState(NextResponse.json({ error: 'OAuth token exchange failed' }, { status: 502 }));
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    return clearOauthState(NextResponse.json({ error: 'Missing access token' }, { status: 401 }));
  }

  const userRes = await fetch('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'now-ahnaf-auth/3.1'
    }
  });

  if (!userRes.ok) {
    return clearOauthState(NextResponse.json({ error: 'Failed to load GitHub profile' }, { status: 502 }));
  }

  const profile = (await userRes.json()) as { id?: number };
  const numericId = typeof profile.id === 'number' ? String(profile.id) : '';

  // Strictly compare immutable numeric GitHub user ID (never username).
  if (!numericId || !timingSafeEqualString(numericId, ownerId)) {
    return clearOauthState(NextResponse.json({ error: 'Forbidden' }, { status: 403 }));
  }

  const sessionToken = signSessionToken(numericId);
  if (!sessionToken) {
    return clearOauthState(NextResponse.json({ error: 'Session secret not configured' }, { status: 503 }));
  }

  const origin = process.env.APP_ORIGIN?.trim() || request.nextUrl.origin;
  const response = NextResponse.redirect(new URL('/studio', origin));
  response.cookies.set(SESSION_COOKIE_NAME, sessionToken, buildSessionCookieOptions());
  return clearOauthState(response);
}
