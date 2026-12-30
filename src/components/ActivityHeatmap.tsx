'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { buildHeatmapSlots } from '@/lib/dates';
import type { HeatmapMap, LogFilter } from '@/lib/dto';

export const LEVEL_COLORS = ['#18201d', '#0e4332', '#0f7150', '#10b981', '#6ee7b7'] as const;
export const HEATMAP_COLS = 53;
export const HEATMAP_GAP = 3;
export const HEATMAP_LABEL_W = 28;
export const HEATMAP_AXIS_GAP = 8;
export const HEATMAP_MIN_WIDTH = 775;

const DAY_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', ''] as const;

export function getIntensityLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

export interface ActivityHeatmapProps {
  heatmap: HeatmapMap;
  referenceIso: string;
  filter: LogFilter;
  onFilterChange: (next: LogFilter) => void;
  source?: 'github' | 'logs';
}

export function ActivityHeatmap({
  heatmap,
  referenceIso,
  filter,
  onFilterChange,
  source = 'logs'
}: ActivityHeatmapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [cellSize, setCellSize] = useState(12);
  const [hovered, setHovered] = useState<{ dateKey: string; count: number } | null>(null);

  const slots = useMemo(() => buildHeatmapSlots(referenceIso), [referenceIso]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const update = () => {
      const available = el.clientWidth - HEATMAP_LABEL_W - HEATMAP_AXIS_GAP - HEATMAP_GAP * (HEATMAP_COLS - 1);
      const computed = Math.floor(available / HEATMAP_COLS);
      setCellSize(Math.min(22, Math.max(11, computed)));
    };

    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const getCountForDay = (dateKey: string): number => {
    const entry = heatmap[dateKey];
    if (!entry) return 0;
    if (filter === 'code') return entry.code;
    if (filter === 'note') return entry.note;
    return entry.total;
  };

  const totalUpdates = useMemo(() => {
    let sum = 0;
    for (const slot of slots) {
      if (!slot.inWindow) continue;
      sum += getCountForDay(slot.dateKey);
    }
    return sum;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, heatmap, filter]);

  const monthByCol = useMemo(() => {
    const map = new Map<number, string>();
    for (const slot of slots) {
      if (slot.monthLabel) map.set(slot.col, slot.monthLabel);
    }
    return map;
  }, [slots]);

  return (
    <section id="heatmap" className="card" aria-labelledby="heatmap-heading">
      <div className="card-head">
        <div>
          <h2 id="heatmap-heading" className="card-title">
            {source === 'github' ? 'GitHub commit heatmap' : 'Activity heatmap'}
          </h2>
          <div className="card-meta mono">
            {source === 'github'
              ? `${totalUpdates} GitHub contribution${totalUpdates === 1 ? '' : 's'} in the last 365 days`
              : `${totalUpdates} public update${totalUpdates === 1 ? '' : 's'} in the last 365 days`}
          </div>
        </div>

        <div className="segmented" role="group" aria-label="Filter heatmap activity">
          {(['all', 'code', 'note'] as const).map((option) => (
            <button
              key={option}
              type="button"
              className="seg-btn"
              aria-pressed={filter === option}
              onClick={() => onFilterChange(option)}
            >
              {option === 'all' ? 'All' : option === 'code' ? 'Code' : 'Notes'}
            </button>
          ))}
        </div>
      </div>

      <div ref={containerRef} className="heatmap-scroll">
        <div className="heatmap-inner" style={{ minWidth: `${HEATMAP_MIN_WIDTH}px` }}>
          {/* Month axis */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${HEATMAP_COLS}, ${cellSize}px)`,
              columnGap: `${HEATMAP_GAP}px`,
              marginLeft: `${HEATMAP_LABEL_W + HEATMAP_AXIS_GAP}px`,
              marginBottom: '6px',
              fontSize: '10px',
              color: 'var(--ink-3)',
              minHeight: '14px'
            }}
            aria-hidden="true"
          >
            {Array.from({ length: HEATMAP_COLS }, (_, col) => (
              <span key={col} style={{ whiteSpace: 'nowrap' }}>
                {monthByCol.get(col) ?? ''}
              </span>
            ))}
          </div>

          {/* Grid body */}
          <div style={{ display: 'flex', alignItems: 'flex-start' }}>
            <div
              style={{
                position: 'sticky',
                left: 0,
                zIndex: 2,
                backgroundColor: 'var(--bg-card)',
                width: `${HEATMAP_LABEL_W}px`,
                paddingRight: `${HEATMAP_AXIS_GAP}px`,
                boxSizing: 'content-box',
                display: 'grid',
                gridTemplateRows: `repeat(7, ${cellSize}px)`,
                rowGap: `${HEATMAP_GAP}px`,
                fontSize: '10px',
                color: 'var(--ink-3)',
                alignItems: 'center'
              }}
              aria-hidden="true"
            >
              {DAY_LABELS.map((label, idx) => (
                <span key={idx}>{label}</span>
              ))}
            </div>

            <div
              role="grid"
              aria-label="365-day Monday-first public activity grid"
              data-testid="heatmap-grid"
              style={{
                display: 'grid',
                gridAutoFlow: 'column',
                gridTemplateColumns: `repeat(${HEATMAP_COLS}, ${cellSize}px)`,
                gridTemplateRows: `repeat(7, ${cellSize}px)`,
                gap: `${HEATMAP_GAP}px`
              }}
            >
              {slots.map((slot) => {
                const count = slot.inWindow ? getCountForDay(slot.dateKey) : 0;
                const level = getIntensityLevel(count);
                const bg = LEVEL_COLORS[level];

                return (
                  <div
                    key={slot.dateKey}
                    role="gridcell"
                    data-date={slot.dateKey}
                    data-in-window={slot.inWindow ? 'true' : 'false'}
                    data-level={slot.inWindow ? String(level) : 'out'}
                    title={
                      slot.inWindow
                        ? `${slot.dateKey}: ${count} update${count === 1 ? '' : 's'}`
                        : undefined
                    }
                    aria-label={
                      slot.inWindow
                        ? `${slot.dateKey}, ${count} public update${count === 1 ? '' : 's'}`
                        : 'Outside 365-day window'
                    }
                    onMouseEnter={slot.inWindow ? () => setHovered({ dateKey: slot.dateKey, count }) : undefined}
                    onMouseLeave={slot.inWindow ? () => setHovered(null) : undefined}
                    style={{
                      width: `${cellSize}px`,
                      height: `${cellSize}px`,
                      borderRadius: '4px',
                      backgroundColor: slot.inWindow ? bg : 'transparent',
                      opacity: slot.inWindow ? 1 : 0.25
                    }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="heatmap-footer">
        <span className="mono">
          {hovered
            ? `${hovered.dateKey}: ${hovered.count} ${source === 'github' ? 'contribution' : 'update'}${hovered.count === 1 ? '' : 's'}`
            : source === 'github'
              ? 'GitHub contributions · Monday-first 53×7 matrix'
              : 'Asia/Dhaka calendar day · Monday-first 53×7 matrix'}
        </span>

        <div className="heatmap-legend" aria-label="Activity intensity legend">
          <span>Less</span>
          {LEVEL_COLORS.map((color, idx) => (
            <span
              key={color}
              className="legend-swatch"
              data-testid={`legend-swatch-${idx}`}
              style={{ backgroundColor: color }}
              aria-hidden="true"
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </section>
  );
}
