import { describe, expect, it, vi } from 'vitest';
import { verifyCronSecret } from './auth';
import {
  clampEffectiveIso,
  isBotLogin,
  isSubstantiveCommit,
  parseNextLinkHeader,
  syncGitHubActivity,
  type SyncDbAdapter
} from './github-sync';

function createMemoryAdapter(options?: {
  locked?: boolean;
  visibility?: 'public' | 'unlisted' | 'private';
  autoPublish?: boolean;
}) {
  const seenExternalIds = new Set<string>();
  const insertedLogs: Array<{
    projectId: string;
    externalId: string;
    summary: string;
    visibility: 'public' | 'private';
    isSubstantive: boolean;
    occurredAt: string;
  }> = [];

  const adapter: SyncDbAdapter = {
    acquireLease: vi.fn().mockResolvedValue(!options?.locked),
    releaseLease: vi.fn().mockResolvedValue(undefined),
    findProjectByRepo: vi.fn().mockResolvedValue({
      id: 'proj-1',
      visibility: options?.visibility ?? 'public',
      auto_publish_commits: options?.autoPublish ?? false
    }),
    insertLog: vi.fn(async (input) => {
      if (seenExternalIds.has(input.externalId)) return false;
      seenExternalIds.add(input.externalId);
      insertedLogs.push(input);
      return true;
    })
  };

  return { adapter, insertedLogs };
}

describe('verifyCronSecret', () => {
  it('rejects missing or wrong bearer tokens', () => {
    process.env.CRON_SECRET = 'super-secret-value';
    expect(verifyCronSecret(null)).toBe(false);
    expect(verifyCronSecret('Bearer wrong')).toBe(false);
    expect(verifyCronSecret('super-secret-value')).toBe(false);
    expect(verifyCronSecret('Bearer super-secret-value')).toBe(true);
  });
});

describe('syncGitHubActivity helpers', () => {
  it('detects bot actors and non-substantive commits', () => {
    expect(isBotLogin('dependabot[bot]')).toBe(true);
    expect(isBotLogin('renovate', 'Bot')).toBe(true);
    expect(isBotLogin('Ahnaf-Zahin-Alif', 'User')).toBe(false);

    expect(isSubstantiveCommit({ sha: '1', distinct: false, message: 'feat: x' })).toBe(false);
    expect(
      isSubstantiveCommit({ sha: '2', distinct: true, message: 'update docs', files: ['README.md', 'pnpm-lock.yaml'] })
    ).toBe(false);
    expect(isSubstantiveCommit({ sha: '3', distinct: true, message: 'docs: tweak readme' })).toBe(false);
    expect(
      isSubstantiveCommit({ sha: '4', distinct: true, message: 'feat: add heatmap', files: ['src/app/page.tsx'] })
    ).toBe(true);
  });

  it('parses Link next header and clamps future timestamps', () => {
    const next = parseNextLinkHeader(
      '<https://api.github.com/users/foo/events?per_page=100&page=2>; rel="next", <https://api.github.com/users/foo/events?per_page=100&page=3>; rel="last"'
    );
    expect(next).toBe('https://api.github.com/users/foo/events?per_page=100&page=2');

    const nowMs = Date.parse('2026-12-26T12:00:00.000Z');
    expect(clampEffectiveIso('2027-05-01T00:00:00.000Z', nowMs)).toBe('2026-12-26T12:00:00.000Z');
    expect(clampEffectiveIso('2026-12-20T00:00:00.000Z', nowMs)).toBe('2026-12-20T00:00:00.000Z');
  });
});

describe('syncGitHubActivity', () => {
  it('exits immediately when sync_state lease is already held', async () => {
    const { adapter } = createMemoryAdapter({ locked: true });
    const fetchMock = vi.fn();

    const result = await syncGitHubActivity({
      adapter,
      fetchImpl: fetchMock as unknown as typeof fetch,
      githubOwner: 'owner',
      githubToken: 'token'
    });

    expect(result.status).toBe('skipped_locked');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('paginates, filters bots/doc-only commits, deduplicates external_id, clamps future dates, and defaults visibility to private', async () => {
    const nowMs = Date.parse('2026-12-26T12:00:00.000Z');
    const { adapter, insertedLogs } = createMemoryAdapter({
      visibility: 'public',
      autoPublish: false
    });

    const page1 = [
      {
        id: 'ev-1',
        type: 'PushEvent',
        created_at: '2026-12-25T10:00:00.000Z',
        actor: { login: 'dependabot[bot]', type: 'Bot' },
        repo: { name: 'owner/sample-app' },
        payload: { commits: [{ sha: 'bot-sha', message: 'chore: bump dep', distinct: true }] }
      },
      {
        id: 'ev-2',
        type: 'PushEvent',
        created_at: '2027-01-10T00:00:00.000Z',
        actor: { login: 'owner', type: 'User' },
        repo: { name: 'owner/sample-app' },
        payload: {
          commits: [
            { sha: 'sha-1', message: 'feat: add view layer', distinct: true, files: ['src/lib/data.ts'] },
            { sha: 'sha-doc', message: 'update docs', distinct: true, files: ['docs/guide.md'] }
          ]
        }
      }
    ];

    const page2 = [
      {
        id: 'ev-3',
        type: 'PushEvent',
        created_at: '2026-12-20T08:00:00.000Z',
        actor: { login: 'owner', type: 'User' },
        repo: { name: 'owner/sample-app' },
        payload: {
          commits: [
            // duplicate external_id should be ignored
            { sha: 'sha-1', message: 'feat: add view layer', distinct: true },
            { sha: 'sha-2', message: 'fix: handle empty state', distinct: true }
          ]
        }
      }
    ];

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(page1), {
          status: 200,
          headers: {
            link: '<https://api.github.com/users/owner/events?per_page=100&page=2>; rel="next"'
          }
        })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify(page2), { status: 200 }));

    const result = await syncGitHubActivity({
      adapter,
      fetchImpl: fetchMock as unknown as typeof fetch,
      githubOwner: 'owner',
      githubToken: 'token',
      nowMs
    });

    expect(result.status).toBe('ok');
    expect(result.fetchedPages).toBe(2);
    expect(result.skippedBots).toBe(1);
    expect(result.skippedNonSubstantive).toBe(1);
    expect(result.insertedLogs).toBe(2);
    expect(insertedLogs[0]?.visibility).toBe('private');
    expect(insertedLogs[0]?.occurredAt).toBe('2026-12-26T12:00:00.000Z');
  });

  it('publishes synced logs only when auto_publish_commits=true and project is public', async () => {
    const { adapter, insertedLogs } = createMemoryAdapter({
      visibility: 'public',
      autoPublish: true
    });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: 'ev-pub',
            type: 'PushEvent',
            created_at: '2026-12-24T12:00:00.000Z',
            actor: { login: 'owner', type: 'User' },
            repo: { name: 'owner/sample-app' },
            payload: { commits: [{ sha: 'pub-1', message: 'feat: launch v3.1', distinct: true }] }
          }
        ]),
        { status: 200 }
      )
    );

    await syncGitHubActivity({
      adapter,
      fetchImpl: fetchMock as unknown as typeof fetch,
      githubOwner: 'owner',
      githubToken: 'token'
    });

    expect(insertedLogs[0]?.visibility).toBe('public');
  });

  it('stops paginating once MAX_PAGES (20) is reached', async () => {
    const nowMs = Date.parse('2026-12-26T12:00:00.000Z');
    const { adapter } = createMemoryAdapter();
    let callCount = 0;

    const fetchMock = vi.fn(async () => {
      callCount++;
      return new Response(
        JSON.stringify([
          {
            id: `ev-${callCount}`,
            type: 'WatchEvent',
            created_at: '2026-12-25T10:00:00.000Z'
          }
        ]),
        {
          status: 200,
          headers: {
            link: `<https://api.github.com/users/owner/events?per_page=100&page=${callCount + 1}>; rel="next"`
          }
        }
      );
    });

    const result = await syncGitHubActivity({
      adapter,
      fetchImpl: fetchMock as unknown as typeof fetch,
      githubOwner: 'owner',
      githubToken: 'token',
      nowMs
    });

    expect(result.status).toBe('ok');
    expect(result.fetchedPages).toBe(20);
    expect(fetchMock).toHaveBeenCalledTimes(20);
  });
});
