import { getPublicDbPool } from './db';
import { toDhakaDateKey } from './dates';
import { fetchGitHubContributionHeatmap } from './github-heatmap';
import type {
  HeatmapMap,
  LogSource,
  ProjectStatus,
  PublicBreakdownItem,
  PublicLogDTO,
  PublicProjectDTO,
  PublicShowcaseDTO
} from './dto';

const QUIET_THRESHOLD_MS = 14 * 24 * 60 * 60 * 1000;

interface PublicProjectRow {
  slug: string;
  title: string;
  description: string;
  status: ProjectStatus;
  repo_full_name: string | null;
  repo_url: string | null;
  live_url: string | null;
  last_meaningful_work_at: Date | string | null;
  milestones_done: number;
  milestones_open: number;
  milestones_dropped: number;
  progress_pct: number | null;
}

interface PublicLogRow {
  project_slug: string;
  project_title: string;
  source: LogSource;
  summary: string;
  is_substantive: boolean;
  effective_at: Date | string;
}

function toIsoString(val: Date | string | null): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export function isProjectQuiet(
  status: ProjectStatus,
  lastMeaningfulWorkAt: string | null,
  nowMs: number
): boolean {
  if (status !== 'active') return false;
  if (!lastMeaningfulWorkAt) return true;
  return nowMs - Date.parse(lastMeaningfulWorkAt) > QUIET_THRESHOLD_MS;
}

export function computeKpi(projects: PublicProjectDTO[]) {
  let active = 0;
  let quiet = 0;
  let shipped = 0;
  let paused = 0;

  for (const p of projects) {
    if (p.status === 'active') {
      active++;
      if (p.is_quiet) quiet++;
    } else if (p.status === 'shipped') {
      shipped++;
    } else {
      paused++;
    }
  }

  return {
    total: active + shipped + paused,
    active,
    quiet,
    shipped,
    paused
  };
}

export function buildHeatmapFromLogs(logs: PublicLogDTO[]): HeatmapMap {
  const map: HeatmapMap = {};
  for (const log of logs) {
    const key = toDhakaDateKey(log.effective_at);
    const existing = map[key] ?? { code: 0, note: 0, total: 0 };
    if (log.source === 'code') {
      existing.code++;
    } else {
      existing.note++;
    }
    existing.total++;
    map[key] = existing;
  }
  return map;
}

export function buildBreakdown(projects: PublicProjectDTO[], logs: PublicLogDTO[]): PublicBreakdownItem[] {
  const codeCount = logs.filter((l) => l.source === 'code').length;
  const noteCount = logs.filter((l) => l.source === 'note').length;
  const shippedCount = projects.filter((p) => p.status === 'shipped').length;
  const pausedCount = projects.filter((p) => p.status === 'paused').length;

  return [
    { label: 'Code updates', count: codeCount, tone: 'emerald' },
    { label: 'Field notes', count: noteCount, tone: 'copper' },
    { label: 'Shipped projects', count: shippedCount, tone: 'orchid' },
    { label: 'Paused projects', count: pausedCount, tone: 'neutral' }
  ];
}

export function buildEmptyShowcase(dbConfigured: boolean, generatedAtIso = new Date().toISOString()): PublicShowcaseDTO {
  return {
    generatedAtIso,
    dbConfigured,
    kpi: { total: 0, active: 0, quiet: 0, shipped: 0, paused: 0 },
    projects: [],
    logs: [],
    heatmap: {},
    breakdown: [
      { label: 'Code updates', count: 0, tone: 'emerald' },
      { label: 'Field notes', count: 0, tone: 'copper' },
      { label: 'Shipped projects', count: 0, tone: 'orchid' },
      { label: 'Paused projects', count: 0, tone: 'neutral' }
    ]
  };
}

/**
 * Public read boundary: strictly queries public_projects_v and public_logs_v
 * via PUBLIC_DATABASE_URL (public_reader role). Never queries base tables or SELECT *.
 */
export async function getPublicShowcase(): Promise<PublicShowcaseDTO> {
  const generatedAtIso = new Date().toISOString();
  const pool = getPublicDbPool();
  if (!pool) {
    return buildEmptyShowcase(false, generatedAtIso);
  }

  const nowMs = Date.parse(generatedAtIso);
  const yearAgoIso = new Date(nowMs - 365 * 24 * 60 * 60 * 1000).toISOString();
  const githubOwner = process.env.GITHUB_OWNER?.trim() || 'Ahnaf-Zahin-Alif';

  const [projectsRes, logsRes, githubHeatmap] = await Promise.all([
    pool.query<PublicProjectRow>(
      `SELECT
        slug,
        title,
        description,
        status,
        repo_full_name,
        repo_url,
        live_url,
        last_meaningful_work_at,
        milestones_done,
        milestones_open,
        milestones_dropped,
        progress_pct
       FROM public_projects_v
       ORDER BY
         CASE status WHEN 'active' THEN 0 WHEN 'shipped' THEN 1 ELSE 2 END,
         last_meaningful_work_at DESC NULLS LAST,
         title ASC`
    ),
    pool.query<PublicLogRow>(
      `SELECT
        project_slug,
        project_title,
        source,
        summary,
        is_substantive,
        effective_at
       FROM public_logs_v
       WHERE effective_at >= $1
       ORDER BY effective_at DESC
       LIMIT 1500`,
      [yearAgoIso]
    ),
    fetchGitHubContributionHeatmap(githubOwner)
  ]);

  const projects: PublicProjectDTO[] = projectsRes.rows.map((r) => {
    const lmw = toIsoString(r.last_meaningful_work_at);
    return {
      slug: r.slug,
      title: r.title,
      description: r.description,
      status: r.status,
      repo_full_name: r.repo_full_name,
      repo_url: r.repo_url,
      live_url: r.live_url,
      last_meaningful_work_at: lmw,
      milestones_done: Number(r.milestones_done ?? 0),
      milestones_open: Number(r.milestones_open ?? 0),
      milestones_dropped: Number(r.milestones_dropped ?? 0),
      progress_pct: r.progress_pct === null ? null : Number(r.progress_pct),
      is_quiet: isProjectQuiet(r.status, lmw, nowMs)
    };
  });

  const logs: PublicLogDTO[] = logsRes.rows.map((r) => ({
    project_slug: r.project_slug,
    project_title: r.project_title,
    source: r.source,
    summary: r.summary,
    is_substantive: Boolean(r.is_substantive),
    effective_at: toIsoString(r.effective_at) ?? generatedAtIso
  }));

  const logsHeatmap = buildHeatmapFromLogs(logs);
  let heatmap: HeatmapMap = logsHeatmap;
  let heatmapSource: 'github' | 'logs' = 'logs';

  if (githubHeatmap) {
    heatmapSource = 'github';
    heatmap = { ...githubHeatmap.heatmap };
    // Keep public note counts layered cleanly alongside GitHub commit counts.
    for (const [dateKey, entry] of Object.entries(logsHeatmap)) {
      if (entry.note > 0) {
        const existing = heatmap[dateKey] ?? { code: 0, note: 0, total: 0 };
        const note = entry.note;
        heatmap[dateKey] = {
          code: existing.code,
          note,
          total: existing.code + note
        };
      }
    }
  }

  const breakdown = buildBreakdown(projects, logs).map((item) =>
    githubHeatmap && item.label === 'Code updates'
      ? { ...item, label: 'GitHub contributions', count: githubHeatmap.totalContributions }
      : item
  );

  return {
    generatedAtIso,
    dbConfigured: true,
    kpi: computeKpi(projects),
    projects,
    logs,
    heatmap,
    heatmapSource,
    breakdown
  };
}
