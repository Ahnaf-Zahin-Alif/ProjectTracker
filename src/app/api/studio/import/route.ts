import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getServerOwnerSession } from '@/lib/auth';
import { getOwnerDbPool } from '@/lib/db';
import type { ProjectStatus } from '@/lib/dto';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_PROJECTS = 50;
const MAX_TASKS_PER_PROJECT = 100;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_URL_LENGTH = 500;
const MAX_REPO_LENGTH = 200;

const VALID_PROJECT_STATUSES = new Set<ProjectStatus>(['active', 'shipped', 'paused']);
const VALID_TASK_STATUSES = new Set<'open' | 'done' | 'dropped'>(['open', 'done', 'dropped']);
const REPO_PATTERN = /^[^/\s]+\/[^/\s]+$/;

interface ValidatedTask {
  title: string;
  status: 'open' | 'done' | 'dropped';
}

interface ValidatedProject {
  slug: string;
  title: string;
  description: string;
  status: ProjectStatus;
  repo_full_name: string | null;
  live_url: string | null;
  tasks: ValidatedTask[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function buildUniqueSlug(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(4).toString('hex');
  return `${base || 'project'}-${suffix}`;
}

function validatePayload(body: unknown): { ok: true; projects: ValidatedProject[] } | { ok: false; error: string } {
  if (!isPlainObject(body) || !Array.isArray(body.projects)) {
    return { ok: false, error: 'Payload must contain a projects array.' };
  }

  if (body.projects.length === 0) {
    return { ok: false, error: 'No projects provided.' };
  }

  if (body.projects.length > MAX_PROJECTS) {
    return { ok: false, error: `Too many projects (maximum ${MAX_PROJECTS}).` };
  }

  const projects: ValidatedProject[] = [];

  for (let i = 0; i < body.projects.length; i += 1) {
    const raw = body.projects[i];
    if (!isPlainObject(raw)) {
      return { ok: false, error: `Project at index ${i} must be an object.` };
    }

    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    if (title.length < 1 || title.length > 120) {
      return { ok: false, error: `Project at index ${i} has an invalid title (1-120 chars).` };
    }

    const description = raw.description === undefined || raw.description === null
      ? ''
      : typeof raw.description === 'string'
        ? raw.description.slice(0, MAX_DESCRIPTION_LENGTH)
        : null;
    if (description === null) {
      return { ok: false, error: `Project "${title}" has an invalid description.` };
    }

    const status = raw.status;
    if (typeof status !== 'string' || !VALID_PROJECT_STATUSES.has(status as ProjectStatus)) {
      return { ok: false, error: `Project "${title}" has an invalid status.` };
    }

    let liveUrl: string | null = null;
    if (raw.live_url !== undefined && raw.live_url !== null) {
      if (
        typeof raw.live_url !== 'string' ||
        raw.live_url.length > MAX_URL_LENGTH ||
        !raw.live_url.startsWith('https://')
      ) {
        return { ok: false, error: `Project "${title}" has an invalid live_url (must start with https://).` };
      }
      liveUrl = raw.live_url;
    }

    let repoFullName: string | null = null;
    if (raw.repo_full_name !== undefined && raw.repo_full_name !== null) {
      if (
        typeof raw.repo_full_name !== 'string' ||
        raw.repo_full_name.length > MAX_REPO_LENGTH ||
        !REPO_PATTERN.test(raw.repo_full_name)
      ) {
        return { ok: false, error: `Project "${title}" has an invalid repo_full_name.` };
      }
      repoFullName = raw.repo_full_name;
    }

    const rawTasks = raw.tasks === undefined ? [] : raw.tasks;
    if (!Array.isArray(rawTasks)) {
      return { ok: false, error: `Project "${title}" tasks must be an array.` };
    }
    if (rawTasks.length > MAX_TASKS_PER_PROJECT) {
      return { ok: false, error: `Project "${title}" has too many tasks (maximum ${MAX_TASKS_PER_PROJECT}).` };
    }

    const tasks: ValidatedTask[] = [];
    for (let j = 0; j < rawTasks.length; j += 1) {
      const rawTask = rawTasks[j];
      if (!isPlainObject(rawTask)) {
        return { ok: false, error: `Project "${title}" task at index ${j} must be an object.` };
      }
      const taskTitle = typeof rawTask.title === 'string' ? rawTask.title.trim() : '';
      if (taskTitle.length < 1 || taskTitle.length > 200) {
        return { ok: false, error: `Project "${title}" task at index ${j} has an invalid title (1-200 chars).` };
      }
      const taskStatus = rawTask.status;
      if (typeof taskStatus !== 'string' || !VALID_TASK_STATUSES.has(taskStatus as 'open' | 'done' | 'dropped')) {
        return { ok: false, error: `Project "${title}" task "${taskTitle}" has an invalid status.` };
      }
      tasks.push({
        title: taskTitle,
        status: taskStatus as 'open' | 'done' | 'dropped'
      });
    }

    projects.push({
      slug: buildUniqueSlug(title),
      title,
      description,
      status: status as ProjectStatus,
      repo_full_name: repoFullName,
      live_url: liveUrl,
      tasks
    });
  }

  return { ok: true, projects };
}

export async function POST(request: NextRequest) {
  const session = await getServerOwnerSession();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const pool = getOwnerDbPool();
  if (!pool) {
    return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const validated = validatePayload(body);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }

  const client = await pool.connect();
  let inTransaction = false;
  let importedTasks = 0;

  try {
    await client.query('BEGIN');
    inTransaction = true;

    for (const project of validated.projects) {
      // Every imported project is strictly forced to visibility = 'private'.
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO projects (slug, title, description, status, visibility, repo_full_name, live_url)
         VALUES ($1, $2, $3, $4, 'private', $5, $6)
         RETURNING id`,
        [
          project.slug,
          project.title,
          project.description,
          project.status,
          project.repo_full_name,
          project.live_url
        ]
      );

      const projectId = inserted.rows[0]?.id;
      if (!projectId) {
        throw new Error('Failed to retrieve inserted project ID');
      }

      for (const task of project.tasks) {
        await client.query(
          `INSERT INTO tasks (project_id, title, status)
           VALUES ($1, $2, $3)`,
          [projectId, task.title, task.status]
        );
        importedTasks += 1;
      }
    }

    await client.query('COMMIT');
    inTransaction = false;

    return NextResponse.json(
      {
        importedProjects: validated.projects.length,
        importedTasks,
        visibility: 'private'
      },
      { status: 201 }
    );
  } catch (err) {
    if (inTransaction) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback errors after a failed transaction
      }
    }

    const pgErr = err as { code?: string; message?: string };
    if (pgErr.code === '23514') {
      const msg =
        typeof pgErr.message === 'string' && pgErr.message.includes('WIP limit')
          ? 'WIP limit exceeded: maximum 3 active projects allowed.'
          : 'Import violates database constraints.';
      return NextResponse.json({ error: msg }, { status: 400 });
    }

    if (pgErr.code === '23505') {
      return NextResponse.json({ error: 'Duplicate project slug encountered.' }, { status: 409 });
    }

    console.error('Studio import failed:', pgErr.code ?? 'UNKNOWN_ERROR');
    return NextResponse.json({ error: 'Import failed.' }, { status: 500 });
  } finally {
    client.release();
  }
}
