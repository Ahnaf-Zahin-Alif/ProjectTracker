import { getOwnerDbPool } from './db';

const LEASE_NAME = 'github_activity';
const LEASE_SECONDS = 240;
const ROLLING_WINDOW_DAYS = 30;
const MAX_PAGES = 20;

export interface GitHubPushCommit {
  sha?: string;
  message?: string;
  distinct?: boolean;
  files?: string[];
}

export interface GitHubEvent {
  id: string;
  type: string;
  created_at: string;
  actor?: { login?: string; type?: string };
  repo?: { name?: string };
  payload?: {
    commits?: GitHubPushCommit[];
  };
}

export interface SyncResult {
  status: 'ok' | 'skipped_locked' | 'unconfigured';
  fetchedPages: number;
  eventsSeen: number;
  insertedLogs: number;
  skippedBots: number;
  skippedNonSubstantive: number;
}

const DOC_OR_LOCKFILE_RE =
  /(^|\/)(readme|changelog|license|contributing|code_of_conduct)(\.[a-z0-9]+)?$|\.md$|\.mdx$|package-lock\.json$|pnpm-lock\.yaml$|yarn\.lock$|bun\.lockb?$|cargo\.lock$|poetry\.lock$|uv\.lock$/i;

export function isBotLogin(login?: string, actorType?: string): boolean {
  if (!login) return false;
  if (actorType?.toLowerCase() === 'bot') return true;
  return login.toLowerCase().endsWith('[bot]');
}

export function isSubstantiveCommit(commit: GitHubPushCommit): boolean {
  if (commit.distinct === false) return false;
  if (commit.files && commit.files.length > 0) {
    const hasCodeFile = commit.files.some((file) => !DOC_OR_LOCKFILE_RE.test(file.trim()));
    if (!hasCodeFile) return false;
  }
  const msg = (commit.message ?? '').trim().toLowerCase();
  if (/^(docs?|chore\(deps\)|bump|lockfile)(\([^)]+\))?:/.test(msg)) {
    return false;
  }
  return msg.length > 0;
}

export function parseNextLinkHeader(header: string | null): string | null {
  if (!header) return null;
  const parts = header.split(',');
  for (const part of parts) {
    const match = part.match(/<([^>]+)>;\s*rel="next"/i);
    if (match?.[1]) return match[1];
  }
  return null;
}

export function clampEffectiveIso(rawIso: string, nowMs: number = Date.now()): string {
  const parsed = Date.parse(rawIso);
  if (Number.isNaN(parsed)) return new Date(nowMs).toISOString();
  return new Date(Math.min(parsed, nowMs)).toISOString();
}

export interface SyncDbAdapter {
  acquireLease(holder: string, leaseSeconds: number): Promise<boolean>;
  releaseLease(holder: string, errorMessage?: string | null): Promise<void>;
  findProjectByRepo(repoFullName: string): Promise<{
    id: string;
    visibility: 'public' | 'unlisted' | 'private';
    auto_publish_commits: boolean;
  } | null>;
  insertLog(input: {
    projectId: string;
    externalId: string;
    summary: string;
    visibility: 'public' | 'private';
    isSubstantive: boolean;
    occurredAt: string;
  }): Promise<boolean>;
}

function createPgSyncAdapter(): SyncDbAdapter | null {
  const pool = getOwnerDbPool();
  if (!pool) return null;

  return {
    async acquireLease(holder, leaseSeconds) {
      const res = await pool.query(
        `UPDATE sync_state
         SET locked_until = now() + ($1::text || ' seconds')::interval,
             locked_by = $2,
             updated_at = now()
         WHERE name = $3
           AND (locked_until IS NULL OR locked_until < now())
         RETURNING name`,
        [leaseSeconds, holder, LEASE_NAME]
      );
      return (res.rowCount ?? 0) > 0;
    },
    async releaseLease(holder, errorMessage = null) {
      await pool.query(
        `UPDATE sync_state
         SET locked_until = NULL,
             locked_by = NULL,
             last_synced_at = CASE WHEN $2::text IS NULL THEN now() ELSE last_synced_at END,
             last_error = $2,
             updated_at = now()
         WHERE name = $1 AND locked_by = $3`,
        [LEASE_NAME, errorMessage, holder]
      );
    },
    async findProjectByRepo(repoFullName) {
      const res = await pool.query<{
        id: string;
        visibility: 'public' | 'unlisted' | 'private';
        auto_publish_commits: boolean;
      }>(
        `SELECT id, visibility, auto_publish_commits
         FROM projects
         WHERE lower(repo_full_name) = lower($1)
         LIMIT 1`,
        [repoFullName]
      );
      return res.rows[0] ?? null;
    },
    async insertLog(input) {
      const res = await pool.query(
        `INSERT INTO logs (
           project_id, external_id, source, summary, visibility, is_substantive, occurred_at, effective_at
         )
         VALUES ($1, $2, 'code', $3, $4, $5, $6, LEAST($6::timestamptz, now()))
         ON CONFLICT (external_id) DO NOTHING`,
        [
          input.projectId,
          input.externalId,
          input.summary,
          input.visibility,
          input.isSubstantive,
          input.occurredAt
        ]
      );
      return (res.rowCount ?? 0) > 0;
    }
  };
}

export interface SyncOptions {
  adapter?: SyncDbAdapter;
  fetchImpl?: typeof fetch;
  githubOwner?: string;
  githubToken?: string;
  nowMs?: number;
  holder?: string;
}

/**
 * Shared idempotent GitHub activity sync used by both the daily Hobby cron
 * (GET /api/cron/sync-github) and /studio "Sync now".
 */
export async function syncGitHubActivity(options: SyncOptions = {}): Promise<SyncResult> {
  const githubOwner = (options.githubOwner ?? process.env.GITHUB_OWNER ?? '').trim();
  const githubToken = (options.githubToken ?? process.env.GITHUB_SYNC_TOKEN ?? '').trim();
  const adapter = options.adapter ?? createPgSyncAdapter();

  if (!adapter || !githubOwner || !githubToken) {
    return {
      status: 'unconfigured',
      fetchedPages: 0,
      eventsSeen: 0,
      insertedLogs: 0,
      skippedBots: 0,
      skippedNonSubstantive: 0
    };
  }

  const holder = options.holder ?? `sync-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const acquired = await adapter.acquireLease(holder, LEASE_SECONDS);
  if (!acquired) {
    return {
      status: 'skipped_locked',
      fetchedPages: 0,
      eventsSeen: 0,
      insertedLogs: 0,
      skippedBots: 0,
      skippedNonSubstantive: 0
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const nowMs = options.nowMs ?? Date.now();
  const cutoffMs = nowMs - ROLLING_WINDOW_DAYS * 24 * 60 * 60 * 1000;

  let fetchedPages = 0;
  let eventsSeen = 0;
  let insertedLogs = 0;
  let skippedBots = 0;
  let skippedNonSubstantive = 0;

  try {
    let nextUrl: string | null = `https://api.github.com/users/${encodeURIComponent(githubOwner)}/events?per_page=100`;

    while (nextUrl && fetchedPages < MAX_PAGES) {
      const response = await fetchImpl(nextUrl, {
        headers: {
          Authorization: `Bearer ${githubToken}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'now-ahnaf-sync/3.1'
        }
      });

      if (!response.ok) {
        throw new Error(`GitHub API error: ${response.status}`);
      }

      fetchedPages++;
      const events = (await response.json()) as GitHubEvent[];
      if (!Array.isArray(events) || events.length === 0) break;

      let reachedOlderThanWindow = false;

      for (const event of events) {
        eventsSeen++;
        const eventMs = Date.parse(event.created_at);
        if (!Number.isNaN(eventMs) && eventMs < cutoffMs) {
          reachedOlderThanWindow = true;
          continue;
        }

        if (event.type !== 'PushEvent') continue;
        if (isBotLogin(event.actor?.login, event.actor?.type)) {
          skippedBots++;
          continue;
        }

        const repoName = event.repo?.name;
        if (!repoName) continue;

        const project = await adapter.findProjectByRepo(repoName);
        if (!project) continue;

        const visibility: 'public' | 'private' =
          project.auto_publish_commits && project.visibility === 'public' ? 'public' : 'private';

        const commits = event.payload?.commits ?? [];
        for (const commit of commits) {
          if (!commit.sha) continue;
          const substantive = isSubstantiveCommit(commit);
          if (!substantive) {
            skippedNonSubstantive++;
            continue;
          }

          const firstLine = (commit.message ?? '').split('\n')[0]?.trim().slice(0, 180) || 'Commit pushed';
          const occurredAt = clampEffectiveIso(event.created_at, nowMs);
          const inserted = await adapter.insertLog({
            projectId: project.id,
            externalId: `gh:commit:${commit.sha}`,
            summary: firstLine,
            visibility,
            isSubstantive: true,
            occurredAt
          });
          if (inserted) insertedLogs++;
        }
      }

      if (reachedOlderThanWindow) break;
      nextUrl = parseNextLinkHeader(response.headers.get('link'));
    }

    await adapter.releaseLease(holder, null);
    return {
      status: 'ok',
      fetchedPages,
      eventsSeen,
      insertedLogs,
      skippedBots,
      skippedNonSubstantive
    };
  } catch (err) {
    await adapter.releaseLease(holder, err instanceof Error ? err.message : 'Unknown sync error');
    throw err;
  }
}
