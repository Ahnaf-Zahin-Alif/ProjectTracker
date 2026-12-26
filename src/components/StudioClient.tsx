'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Command,
  Download,
  LogOut,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Upload
} from 'lucide-react';
import type { StudioImportedProject } from '@/lib/dto';
import {
  type StudioLocalProject,
  exportStudioJson,
  loadStudioProjects,
  previewStudioImport,
  saveStudioProjects
} from '@/lib/studio-storage';

const DEFAULT_POMODORO_SECONDS = 25 * 60;

export function StudioClient({ ownerGithubId }: { ownerGithubId: string }) {
  const [projects, setProjects] = useState<StudioLocalProject[]>([]);
  const [secondsLeft, setSecondsLeft] = useState(DEFAULT_POMODORO_SECONDS);
  const [running, setRunning] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [newProjectTitle, setNewProjectTitle] = useState('');
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<StudioImportedProject[] | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [savingImport, setSavingImport] = useState(false);

  useEffect(() => {
    setProjects(loadStudioProjects());
  }, []);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const persistProjects = (next: StudioLocalProject[]) => {
    setProjects(next);
    saveStudioProjects(next);
  };

  const handleAddProject = (e: React.FormEvent) => {
    e.preventDefault();
    const title = newProjectTitle.trim();
    if (!title) return;
    persistProjects([
      ...projects,
      {
        id: `local-${Date.now()}`,
        title,
        description: '',
        status: 'active',
        tasks: []
      }
    ]);
    setNewProjectTitle('');
  };

  const handleMoveTask = (
    projectId: string,
    taskId: string,
    direction: 'prev' | 'next'
  ) => {
    const order: Array<'todo' | 'in_progress' | 'done'> = ['todo', 'in_progress', 'done'];
    const nextProjects = projects.map((project) => {
      if (project.id !== projectId) return project;
      return {
        ...project,
        tasks: project.tasks.map((task) => {
          if (task.id !== taskId) return task;
          const idx = order.indexOf(task.status);
          const nextIdx = direction === 'next' ? Math.min(2, idx + 1) : Math.max(0, idx - 1);
          return { ...task, status: order[nextIdx] ?? task.status };
        })
      };
    });
    persistProjects(nextProjects);
  };

  const handleAddTask = (projectId: string) => {
    const title = window.prompt('Task title');
    if (!title || !title.trim()) return;
    persistProjects(
      projects.map((p) =>
        p.id === projectId
          ? {
              ...p,
              tasks: [...p.tasks, { id: `task-${Date.now()}`, title: title.trim(), status: 'todo' }]
            }
          : p
      )
    );
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch('/api/studio/sync', { method: 'POST' });
      const data = (await res.json()) as {
        status?: string;
        insertedLogs?: number;
        error?: string;
      };
      if (!res.ok) {
        setSyncMessage(data.error ?? `Sync failed (${res.status})`);
      } else {
        setSyncMessage(
          data.status === 'skipped_locked'
            ? 'Sync already running.'
            : data.status === 'unconfigured'
              ? 'Sync env vars not configured yet.'
              : `Synced: ${data.insertedLogs ?? 0} new logs.`
        );
      }
    } catch {
      setSyncMessage('Network error during sync.');
    } finally {
      setSyncing(false);
    }
  };

  const handleExport = () => {
    const blob = new Blob([exportStudioJson(projects)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `now-ahnaf-studio-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePreviewImport = () => {
    setImportError(null);
    setImportStatus(null);
    try {
      setImportPreview(previewStudioImport(importText));
    } catch {
      setImportPreview(null);
      setImportError('Invalid JSON format.');
    }
  };

  const handleSaveImport = async () => {
    if (!importPreview || importPreview.length === 0) return;
    setSavingImport(true);
    setImportError(null);
    setImportStatus(null);
    try {
      const res = await fetch('/api/studio/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projects: importPreview })
      });
      const data = (await res.json()) as {
        importedProjects?: number;
        importedTasks?: number;
        error?: string;
      };
      if (!res.ok) {
        setImportError(data.error ?? `Import failed (${res.status})`);
      } else {
        setImportStatus(
          `Saved ${data.importedProjects ?? 0} project(s) and ${data.importedTasks ?? 0} task(s) as private.`
        );
      }
    } catch {
      setImportError('Network error during import.');
    } finally {
      setSavingImport(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/';
  };

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <main className="main-content">
      <header className="page-header">
        <div>
          <h1 className="page-title">Studio</h1>
          <p className="page-subtitle mono">Owner ID: {ownerGithubId}</p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button type="button" className="cta-primary" onClick={handleSyncNow} disabled={syncing}>
            <RefreshCw size={14} aria-hidden="true" />
            <span>{syncing ? 'Syncing...' : 'Sync now'}</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setPaletteOpen((prev) => !prev)}
          >
            <Command size={14} aria-hidden="true" />
            <span>Ctrl+K</span>
          </button>
          <Link href="/" className="btn-secondary">
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Public view</span>
          </Link>
          <button type="button" className="btn-secondary" onClick={handleLogout}>
            <LogOut size={14} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      {syncMessage && <div className="empty-box mono">{syncMessage}</div>}

      <div className="projects-grid">
        {/* Focus Timer (localStorage isolated in /studio) */}
        <section className="card" aria-labelledby="timer-heading">
          <div className="card-accent-bar" style={{ background: 'var(--c1)' }} />
          <div className="card-head">
            <h2 id="timer-heading" className="card-title">
              Focus timer
            </h2>
            <span className="card-meta mono">Local client state</span>
          </div>
          <div className="kpi-value mono" style={{ fontSize: '40px', marginBottom: '14px' }}>
            {mins}:{secs}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="cta-primary"
              onClick={() => setRunning((prev) => !prev)}
            >
              {running ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              <span>{running ? 'Pause' : 'Start'}</span>
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setRunning(false);
                setSecondsLeft(DEFAULT_POMODORO_SECONDS);
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </section>

        {/* Export -> Import Preview (defaults every imported item to private) */}
        <section className="card" aria-labelledby="import-heading">
          <div className="card-head">
            <h2 id="import-heading" className="card-title">
              JSON export / import preview
            </h2>
            <button type="button" className="btn-secondary" onClick={handleExport}>
              <Download size={14} aria-hidden="true" />
              <span>Export</span>
            </button>
          </div>
          <textarea
            className="studio-textarea"
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder='{"projects": [{"title": "Demo", "status": "active"}]}'
            aria-label="Paste backup JSON to preview import"
          />
          <div style={{ display: 'flex', gap: '8px', marginTop: '10px', alignItems: 'center' }}>
            <button type="button" className="btn-secondary" onClick={handlePreviewImport}>
              <Upload size={14} aria-hidden="true" />
              <span>Preview import</span>
            </button>
            {importError && <span style={{ color: 'var(--c2-fg)', fontSize: '12px' }}>{importError}</span>}
          </div>
          {importPreview && (
            <div className="empty-box" style={{ marginTop: '10px' }}>
              <div className="mono" style={{ marginBottom: '6px' }}>
                {importPreview.length} project(s) previewed (all forced to visibility: private)
              </div>
              <ul style={{ margin: 0, paddingLeft: '18px' }}>
                {importPreview.map((item, idx) => (
                  <li key={`${item.title}-${idx}`}>
                    {item.title} — <span className="mono">{item.visibility}</span> ({item.tasks.length} tasks)
                  </li>
                ))}
              </ul>
              <div style={{ display: 'flex', gap: '8px', marginTop: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="cta-primary"
                  onClick={handleSaveImport}
                  disabled={savingImport || importPreview.length === 0}
                >
                  <span>{savingImport ? 'Saving...' : 'Save to DB'}</span>
                </button>
                {importStatus && (
                  <span className="mono" style={{ fontSize: '12px', color: 'var(--c1-fg)' }}>
                    {importStatus}
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Local Kanban (no drag-and-drop) */}
      <section className="card" aria-labelledby="kanban-heading">
        <div className="card-head">
          <h2 id="kanban-heading" className="card-title">
            Local workspace board
          </h2>
          <form onSubmit={handleAddProject} style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              className="studio-input"
              value={newProjectTitle}
              onChange={(e) => setNewProjectTitle(e.target.value)}
              placeholder="New local project..."
              aria-label="New local project title"
            />
            <button type="submit" className="btn-secondary">
              Add
            </button>
          </form>
        </div>

        {projects.length === 0 ? (
          <div className="empty-box">No local studio projects saved yet.</div>
        ) : (
          <div className="projects-grid">
            {projects.map((project) => (
              <article key={project.id} className="card" style={{ background: 'var(--bg-well)' }}>
                <div className="card-head" style={{ marginBottom: '8px' }}>
                  <h3 className="card-title">{project.title}</h3>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => handleAddTask(project.id)}
                  >
                    + Task
                  </button>
                </div>
                {project.tasks.length === 0 ? (
                  <p className="card-meta">No tasks yet.</p>
                ) : (
                  <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '6px' }}>
                    {project.tasks.map((task) => (
                      <li
                        key={task.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          padding: '6px 8px',
                          borderRadius: '6px',
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border)'
                        }}
                      >
                        <span style={{ fontSize: '13px' }}>{task.title}</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <span className="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
                            {task.status}
                          </span>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label="Move task back"
                            onClick={() => handleMoveTask(project.id, task.id, 'prev')}
                          >
                            <ChevronLeft size={14} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label="Move task forward"
                            onClick={() => handleMoveTask(project.id, task.id, 'next')}
                          >
                            <ChevronRight size={14} />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {paletteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(8, 11, 10, 0.78)',
            display: 'grid',
            placeItems: 'center',
            padding: '16px',
            zIndex: 50
          }}
          onClick={() => setPaletteOpen(false)}
        >
          <div
            className="card"
            style={{ maxWidth: '420px', width: '100%' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="card-head">
              <h2 className="card-title">Quick commands</h2>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setPaletteOpen(false)}
              >
                Esc
              </button>
            </div>
            <div style={{ display: 'grid', gap: '8px' }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setPaletteOpen(false);
                  void handleSyncNow();
                }}
              >
                Sync GitHub activity now
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setPaletteOpen(false);
                  handleExport();
                }}
              >
                Export local studio JSON
              </button>
              <Link href="/" className="btn-secondary" onClick={() => setPaletteOpen(false)}>
                Open public showcase
              </Link>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
