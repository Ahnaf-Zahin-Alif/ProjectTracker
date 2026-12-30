'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ExternalLink,
  FolderKanban,
  ListChecks,
  Lock,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';
import type { LogFilter, PublicProjectDTO, PublicShowcaseDTO } from '@/lib/dto';
import { ActivityHeatmap } from './ActivityHeatmap';
import { RelativeDate } from './RelativeDate';

function StatusChip({ project }: { project: PublicProjectDTO }) {
  if (project.status === 'shipped') {
    return (
      <span className="chip chip-shipped">
        <span aria-hidden="true">◆</span> Shipped
      </span>
    );
  }
  if (project.status === 'paused') {
    return (
      <span className="chip chip-paused">
        <span aria-hidden="true">❚❚</span> Paused
      </span>
    );
  }
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
      <span className="chip chip-active">
        <span aria-hidden="true">●</span> Active
      </span>
      {project.is_quiet && (
        <span className="chip chip-quiet">
          <span aria-hidden="true">○</span> Quiet
        </span>
      )}
    </span>
  );
}

function topAccentColor(project: PublicProjectDTO): string {
  if (project.status === 'shipped') return 'var(--c3)';
  if (project.status === 'paused') return 'var(--paused-bd)';
  return project.is_quiet ? 'var(--c2)' : 'var(--c1)';
}

function barToneColor(tone: 'emerald' | 'copper' | 'orchid' | 'neutral'): string {
  if (tone === 'copper') return 'var(--c2)';
  if (tone === 'orchid') return 'var(--c3)';
  if (tone === 'neutral') return 'var(--paused-fg)';
  return 'var(--c1)';
}

export function PublicShowcaseClient({
  data,
  showStudioLink = false
}: {
  data: PublicShowcaseDTO;
  showStudioLink?: boolean;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [filter, setFilter] = useState<LogFilter>('all');

  const filteredLogs = useMemo(() => {
    if (filter === 'all') return data.logs;
    return data.logs.filter((l) => l.source === filter);
  }, [data.logs, filter]);

  const maxBreakdown = useMemo(
    () => Math.max(1, ...data.breakdown.map((b) => b.count)),
    [data.breakdown]
  );

  return (
    <div className="app-shell">
      <aside
        className={`sidebar${collapsed ? ' collapsed' : ''}`}
        aria-label="Primary navigation"
      >
        <div className="sidebar-top">
          <div className="brand-row">
            <Link href="/" className="brand" aria-label="Now · Ahnaf home">
              <span className="brand-mark" aria-hidden="true">
                N
              </span>
              {!collapsed && <span className="brand-title">Now · Ahnaf</span>}
            </Link>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!collapsed}
            >
              {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          </div>

          <nav className="nav-group" aria-label="Sections">
            {!collapsed && <div className="nav-label">Explore</div>}
            <a href="#projects" className="nav-link active">
              <FolderKanban size={16} aria-hidden="true" />
              {!collapsed && <span>Projects</span>}
            </a>
            <a href="#updates" className="nav-link">
              <ListChecks size={16} aria-hidden="true" />
              {!collapsed && <span>Updates</span>}
            </a>
            <a href="#heatmap" className="nav-link">
              <Activity size={16} aria-hidden="true" />
              {!collapsed && <span>Heatmap</span>}
            </a>
            <a
              href="https://github.com/Ahnaf-Zahin-Alif"
              target="_blank"
              rel="noreferrer"
              className="nav-link"
            >
              <ExternalLink size={16} aria-hidden="true" />
              {!collapsed && <span>Portfolio ↗</span>}
            </a>
          </nav>

          {!collapsed && (
            <div className="filter-stack" role="group" aria-label="Sidebar activity filter">
              <div className="nav-label">Activity source</div>
              {(['all', 'code', 'note'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  className="filter-btn"
                  aria-pressed={filter === option}
                  onClick={() => setFilter(option)}
                >
                  <span aria-hidden="true">
                    {option === 'code' ? '■' : option === 'note' ? '○' : '●'}
                  </span>
                  <span>{option === 'all' ? 'All updates' : option === 'code' ? 'Code' : 'Notes'}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {showStudioLink && (
          <div className="sidebar-footer">
            <Link href="/studio" className="studio-quiet-link" aria-label="Owner Studio">
              <Lock size={14} aria-hidden="true" />
              {!collapsed && <span>Studio</span>}
            </Link>
          </div>
        )}
      </aside>

      <main className="main-content">
        <header className="page-header">
          <div>
            <h1 className="page-title">Now · Ahnaf</h1>
            <p className="page-subtitle">
              Current build queue, shipped work, and verified public updates.
            </p>
          </div>
        </header>

        {/* Dominant Top-Left KPI Row: 3 mutually exclusive cards */}
        <section className="kpi-grid" aria-label="Project status summary">
          <article className="card" data-testid="kpi-active">
            <div className="card-accent-bar" style={{ background: 'var(--c1)' }} />
            <div className="kpi-label">
              <span aria-hidden="true" style={{ color: 'var(--c1-fg)' }}>●</span> Active WIP
            </div>
            <div className="kpi-value-row">
              <span className="kpi-value mono">{data.kpi.active} / 3</span>
              {data.kpi.quiet > 0 && (
                <span className="chip chip-quiet">
                  <span aria-hidden="true">○</span> {data.kpi.quiet} quiet
                </span>
              )}
            </div>
          </article>

          <article className="card" data-testid="kpi-shipped">
            <div className="card-accent-bar" style={{ background: 'var(--c3)' }} />
            <div className="kpi-label">
              <span aria-hidden="true" style={{ color: 'var(--c3-fg)' }}>◆</span> Shipped
            </div>
            <div className="kpi-value-row">
              <span className="kpi-value mono">{data.kpi.shipped}</span>
              <span className="kpi-sub">completed public archive</span>
            </div>
          </article>

          <article className="card" data-testid="kpi-paused">
            <div className="card-accent-bar" style={{ background: 'var(--paused-bd)' }} />
            <div className="kpi-label">
              <span aria-hidden="true" style={{ color: 'var(--paused-fg)' }}>❚❚</span> Paused
            </div>
            <div className="kpi-value-row">
              <span className="kpi-value mono">{data.kpi.paused}</span>
              <span className="kpi-sub">{data.kpi.total} total public</span>
            </div>
          </article>
        </section>

        {/* Heatmap + Horizontal Breakdown Row (1.618fr / 1fr at >= 1480px) */}
        <div className="analytics-row">
          <ActivityHeatmap
            heatmap={data.heatmap}
            referenceIso={data.generatedAtIso}
            filter={filter}
            onFilterChange={setFilter}
            source={data.heatmapSource}
          />

          <section className="card" aria-labelledby="breakdown-heading">
            <div className="card-head">
              <h2 id="breakdown-heading" className="card-title">
                Breakdown
              </h2>
              <span className="card-meta mono">Horizontal counts</span>
            </div>
            <div className="breakdown-list">
              {data.breakdown.map((item) => {
                const widthPct = item.count > 0 ? Math.max(4, Math.round((item.count / maxBreakdown) * 100)) : 0;
                return (
                  <div key={item.label} className="breakdown-row">
                    <div className="breakdown-label-row">
                      <span>{item.label}</span>
                      <span className="mono" style={{ color: 'var(--ink-1)' }}>
                        {item.count}
                      </span>
                    </div>
                    <div className="bar-track" aria-hidden="true">
                      <div
                        className="bar-fill"
                        style={{ width: `${widthPct}%`, backgroundColor: barToneColor(item.tone) }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Projects Grid */}
        <section id="projects" aria-labelledby="projects-heading">
          <div className="card-head">
            <h2 id="projects-heading" className="card-title">
              Public projects
            </h2>
            <span className="card-meta mono">{data.projects.length} shown</span>
          </div>

          {data.projects.length === 0 ? (
            <div className="empty-box">
              {data.dbConfigured
                ? 'No public projects published yet.'
                : 'Database not configured yet. Set PUBLIC_DATABASE_URL to read public_projects_v and public_logs_v.'}
            </div>
          ) : (
            <div className="projects-grid">
              {data.projects.map((project) => {
                const totalMilestones = project.milestones_done + project.milestones_open;
                return (
                  <article key={project.slug} className="card project-card">
                    <div className="card-accent-bar" style={{ background: topAccentColor(project) }} />

                    <div className="card-head" style={{ marginBottom: 0 }}>
                      <h3 className="card-title">
                        {project.repo_full_name && project.repo_url ? (
                          <a href={project.repo_url} target="_blank" rel="noreferrer" className="ext-link">
                            {project.title}
                          </a>
                        ) : (
                          project.title
                        )}
                      </h3>
                      <StatusChip project={project} />
                    </div>

                    {project.description && <p className="project-desc">{project.description}</p>}

                    <div>
                      <div className="project-progress-row">
                        <span className="mono">
                          {project.progress_pct === null
                            ? 'No milestones'
                            : `${project.progress_pct}% (${project.milestones_done}/${totalMilestones})`}
                          {project.milestones_dropped > 0 ? ` · ${project.milestones_dropped} dropped` : ''}
                        </span>
                      </div>
                      <div className="bar-track" style={{ marginTop: '6px' }} aria-hidden="true">
                        <div
                          className="bar-fill"
                          style={{
                            width: `${project.progress_pct ?? 0}%`,
                            backgroundColor: topAccentColor(project)
                          }}
                        />
                      </div>
                    </div>

                    <div className="project-footer">
                      <span>
                        {project.last_meaningful_work_at ? (
                          <>
                            Updated <RelativeDate iso={project.last_meaningful_work_at} />
                          </>
                        ) : (
                          'No updates logged yet'
                        )}
                      </span>

                      <div className="project-links">
                        {project.repo_full_name && project.repo_url && (
                          <a href={project.repo_url} target="_blank" rel="noreferrer" className="ext-link">
                            Repo ↗
                          </a>
                        )}
                        {project.live_url && (
                          <a href={project.live_url} target="_blank" rel="noreferrer" className="ext-link">
                            Live ↗
                          </a>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Updates Ledger */}
        <section id="updates" className="card" aria-labelledby="updates-heading">
          <div className="card-head">
            <h2 id="updates-heading" className="card-title">
              Recent updates
            </h2>
            <span className="card-meta mono">
              {filteredLogs.length} {filter === 'all' ? 'total' : filter}
            </span>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="empty-box">No public updates match the current filter.</div>
          ) : (
            <div className="ledger-wrap">
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Source</th>
                    <th scope="col">Project</th>
                    <th scope="col">Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLogs.slice(0, 50).map((log, idx) => (
                    <tr key={`${log.project_slug}-${log.effective_at}-${idx}`}>
                      <td>
                        <RelativeDate iso={log.effective_at} />
                      </td>
                      <td>
                        <span className={`chip ${log.source === 'code' ? 'chip-code' : 'chip-note'}`}>
                          <span aria-hidden="true">{log.source === 'code' ? '■' : '○'}</span>{' '}
                          {log.source === 'code' ? 'Code' : 'Note'}
                        </span>
                      </td>
                      <td>{log.project_title}</td>
                      <td className="ledger-summary">{log.summary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <footer className="page-footer">
          <span>Now · Ahnaf</span>
          {showStudioLink && (
            <Link href="/studio" className="studio-quiet-link">
              <Lock size={13} aria-hidden="true" />
              <span>Studio</span>
            </Link>
          )}
        </footer>
      </main>
    </div>
  );
}
