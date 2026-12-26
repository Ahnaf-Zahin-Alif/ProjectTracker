import { NextResponse } from 'next/server';
import { getServerOwnerSession } from '@/lib/auth';
import { syncGitHubActivity } from '@/lib/github-sync';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST() {
  const session = await getServerOwnerSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await syncGitHubActivity({ holder: `studio-${session.githubId}` });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    console.error('Manual studio sync failed:', err);
    return NextResponse.json({ error: 'Sync failed' }, { status: 500 });
  }
}
