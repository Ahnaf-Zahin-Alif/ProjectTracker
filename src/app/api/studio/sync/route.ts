import { NextRequest, NextResponse } from 'next/server';
import { isLocalStudioRequest } from '@/lib/local-studio';
import { syncGitHubActivity } from '@/lib/github-sync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  if (!isLocalStudioRequest(request.headers.get('host'))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  try {
    const result = await syncGitHubActivity({ holder: 'local-studio' });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    console.error('Manual studio sync failed:', err);
    return NextResponse.json({ error: 'Sync failed' }, { status: 500 });
  }
}
