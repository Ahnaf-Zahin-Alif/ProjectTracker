import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ActivityHeatmap, LEVEL_COLORS } from './ActivityHeatmap';
import { PublicShowcaseClient } from './PublicShowcaseClient';
import { computeKpi } from '@/lib/data-service';
import type { PublicProjectDTO, PublicShowcaseDTO } from '@/lib/dto';

describe('ActivityHeatmap', () => {
  it('renders 371 slots, strictly 365 in-window cells, Monday-first, empty {} state, and legend matching LEVEL_COLORS', () => {
    render(
      <ActivityHeatmap
        heatmap={{}}
        referenceIso="2026-12-26T12:00:00.000Z"
        filter="all"
        onFilterChange={vi.fn()}
      />
    );

    expect(screen.getByText(/0 public updates in the last 365 days/i)).toBeInTheDocument();

    const grid = screen.getByTestId('heatmap-grid');
    const allCells = grid.querySelectorAll('[role="gridcell"]');
    const inWindowCells = grid.querySelectorAll('[data-in-window="true"]');

    expect(allCells).toHaveLength(371);
    expect(inWindowCells).toHaveLength(365);

    // First slot in Monday-first grid must be a Monday (UTC day = 1)
    const firstDate = allCells[0]?.getAttribute('data-date') ?? '';
    const [y, m, d] = firstDate.split('-').map(Number);
    const firstUtcDay = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1)).getUTCDay();
    expect(firstUtcDay).toBe(1);

    // Legend matches LEVEL_COLORS identically
    LEVEL_COLORS.forEach((hex, idx) => {
      const swatch = screen.getByTestId(`legend-swatch-${idx}`);
      expect(swatch).toHaveStyle({ backgroundColor: hex });
    });
  });
});

describe('PublicShowcaseClient invariants', () => {
  it('sums mutually exclusive KPI cards to total, shows No milestones when null, hides null links, and omits forbidden labels', () => {
    const projects: PublicProjectDTO[] = [
      {
        slug: 'alpha-service',
        title: 'Alpha Service',
        description: 'Active project without milestones.',
        status: 'active',
        repo_full_name: null,
        repo_url: null,
        live_url: null,
        last_meaningful_work_at: null,
        milestones_done: 0,
        milestones_open: 0,
        milestones_dropped: 2,
        progress_pct: null,
        is_quiet: true
      },
      {
        slug: 'beta-archive',
        title: 'Beta Archive',
        description: 'Shipped project.',
        status: 'shipped',
        repo_full_name: 'owner/beta-archive',
        repo_url: 'https://github.com/owner/beta-archive',
        live_url: 'https://beta.example.com',
        last_meaningful_work_at: '2026-12-20T00:00:00.000Z',
        milestones_done: 3,
        milestones_open: 0,
        milestones_dropped: 0,
        progress_pct: 100,
        is_quiet: false
      },
      {
        slug: 'gamma-paused',
        title: 'Gamma Paused',
        description: 'Paused project.',
        status: 'paused',
        repo_full_name: null,
        repo_url: null,
        live_url: null,
        last_meaningful_work_at: '2026-11-01T00:00:00.000Z',
        milestones_done: 1,
        milestones_open: 1,
        milestones_dropped: 0,
        progress_pct: 50,
        is_quiet: false
      }
    ];

    const kpi = computeKpi(projects);
    expect(kpi.active + kpi.shipped + kpi.paused).toBe(kpi.total);
    expect(kpi.total).toBe(3);
    expect(kpi.quiet).toBe(1);

    const data: PublicShowcaseDTO = {
      generatedAtIso: '2026-12-26T12:00:00.000Z',
      dbConfigured: true,
      kpi,
      projects,
      logs: [],
      heatmap: {},
      breakdown: [
        { label: 'Code updates', count: 0, tone: 'emerald' },
        { label: 'Field notes', count: 0, tone: 'copper' },
        { label: 'Shipped projects', count: 1, tone: 'orchid' },
        { label: 'Paused projects', count: 1, tone: 'neutral' }
      ]
    };

    const { container } = render(<PublicShowcaseClient data={data} />);

    expect(screen.getByText(/No milestones · 2 dropped/i)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Repo ↗/i })).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: /Live ↗/i })).toHaveLength(1);

    const text = container.textContent ?? '';
    expect(text).not.toMatch(/Drifting|Neglected|Left Behind/i);
  });
});
