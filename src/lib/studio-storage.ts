import type { ProjectStatus, StudioImportedProject } from './dto';

export const STUDIO_KEYS = {
  PROJECTS: 'pt_projects_v3',
  TIMER: 'pt_timer_v3',
  NOTES: 'pt_notes_v3'
} as const;

export interface StudioTask {
  id: string;
  title: string;
  status: 'todo' | 'in_progress' | 'done';
}

export interface StudioLocalProject {
  id: string;
  title: string;
  description: string;
  status: ProjectStatus;
  tasks: StudioTask[];
}

export function loadStudioProjects(): StudioLocalProject[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STUDIO_KEYS.PROJECTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as StudioLocalProject[]) : [];
  } catch {
    return [];
  }
}

export function saveStudioProjects(projects: StudioLocalProject[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STUDIO_KEYS.PROJECTS, JSON.stringify(projects));
  } catch {
    // Ignore quota errors in client scratch storage
  }
}

export function exportStudioJson(projects: StudioLocalProject[]): string {
  return JSON.stringify(
    {
      version: '3.1',
      exportedAt: new Date().toISOString(),
      projects
    },
    null,
    2
  );
}

/**
 * Parses a legacy backup JSON and defaults EVERY imported item strictly to visibility='private'.
 */
export function previewStudioImport(rawJson: string): StudioImportedProject[] {
  const parsed = JSON.parse(rawJson) as { projects?: Array<Record<string, unknown>> };
  const items = Array.isArray(parsed.projects) ? parsed.projects : [];

  return items
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const rawStatus = String(item.status ?? 'active');
      const status: ProjectStatus =
        rawStatus === 'shipped' || rawStatus === 'completed'
          ? 'shipped'
          : rawStatus === 'paused'
            ? 'paused'
            : 'active';

      const live = typeof item.live_url === 'string' && item.live_url.startsWith('https://')
        ? item.live_url
        : null;

      const repo = typeof item.repo_full_name === 'string' && /^[^/\s]+\/[^/\s]+$/.test(item.repo_full_name)
        ? item.repo_full_name
        : null;

      const rawTasks = Array.isArray(item.tasks) ? item.tasks : [];
      const tasks = rawTasks
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
        .map((t) => ({
          title: String(t.title ?? 'Untitled task').slice(0, 200),
          status: (t.completed || t.status === 'done'
            ? 'done'
            : t.status === 'dropped'
              ? 'dropped'
              : 'open') as 'open' | 'done' | 'dropped'
        }));

      return {
        title: String(item.title ?? 'Untitled project').slice(0, 120),
        description: String(item.description ?? ''),
        status,
        visibility: 'private' as const,
        repo_full_name: repo,
        live_url: live,
        tasks
      };
    });
}
