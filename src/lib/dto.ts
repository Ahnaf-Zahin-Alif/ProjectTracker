export type ProjectStatus = 'active' | 'shipped' | 'paused';
export type ProjectVisibility = 'public' | 'unlisted' | 'private';
export type LogSource = 'code' | 'note';
export type LogFilter = 'all' | LogSource;

/**
 * Public DTO strictly matching public_projects_v.
 * Intentionally omits: id, external_id, dropped_reason, blocker_note, snoozed_until, due_at.
 */
export interface PublicProjectDTO {
  slug: string;
  title: string;
  description: string;
  status: ProjectStatus;
  repo_full_name: string | null;
  repo_url: string | null;
  live_url: string | null;
  last_meaningful_work_at: string | null;
  milestones_done: number;
  milestones_open: number;
  milestones_dropped: number;
  progress_pct: number | null;
  is_quiet: boolean;
}

/**
 * Public log DTO strictly matching public_logs_v.
 * Intentionally omits: id, external_id, dropped_reason, blocker_note, snoozed_until, due_at.
 */
export interface PublicLogDTO {
  project_slug: string;
  project_title: string;
  source: LogSource;
  summary: string;
  is_substantive: boolean;
  effective_at: string;
}

export interface HeatmapDayCounts {
  code: number;
  note: number;
  total: number;
}

export type HeatmapMap = Record<string, HeatmapDayCounts>;

export interface PublicKpiSummary {
  total: number;
  active: number;
  quiet: number;
  shipped: number;
  paused: number;
}

export interface PublicBreakdownItem {
  label: string;
  count: number;
  tone: 'emerald' | 'copper' | 'orchid' | 'neutral';
}

export interface PublicShowcaseDTO {
  generatedAtIso: string;
  dbConfigured: boolean;
  kpi: PublicKpiSummary;
  projects: PublicProjectDTO[];
  logs: PublicLogDTO[];
  heatmap: HeatmapMap;
  heatmapSource?: 'github' | 'logs';
  breakdown: PublicBreakdownItem[];
}

export interface StudioImportedProject {
  title: string;
  description: string;
  status: ProjectStatus;
  visibility: 'private';
  repo_full_name: string | null;
  live_url: string | null;
  tasks: Array<{ title: string; status: 'open' | 'done' | 'dropped' }>;
}
