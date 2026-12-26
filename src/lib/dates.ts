export const DHAKA_TZ = 'Asia/Dhaka';
export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Formats an ISO timestamp or Date as YYYY-MM-DD in Asia/Dhaka using Date.UTC arithmetic.
 */
export function toDhakaDateKey(input: string | Date): string {
  const ms = typeof input === 'string' ? Date.parse(input) : input.getTime();
  const shifted = new Date(ms + DHAKA_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Deterministic SSR date label (UTC-based on Asia/Dhaka shifted day) to prevent hydration mismatch.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatDeterministicDate(iso: string): string {
  const key = toDhakaDateKey(iso);
  const [y, m, d] = key.split('-').map(Number);
  if (!y || !m || !d) return key;
  return `${MONTHS[m - 1] ?? 'Jan'} ${d}, ${y}`;
}

/**
 * Client-side relative date string computed from raw UTC ISO timestamp.
 */
export function formatRelativeDate(iso: string, nowMs: number = Date.now()): string {
  const thenKey = toDhakaDateKey(iso);
  const nowKey = toDhakaDateKey(new Date(nowMs));
  const [ty, tm, td] = thenKey.split('-').map(Number);
  const [ny, nm, nd] = nowKey.split('-').map(Number);
  if (!ty || !tm || !td || !ny || !nm || !nd) return formatDeterministicDate(iso);

  const thenUtc = Date.UTC(ty, tm - 1, td);
  const nowUtc = Date.UTC(ny, nm - 1, nd);
  const diffDays = Math.round((nowUtc - thenUtc) / DAY_MS);

  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return '1d ago';
  if (diffDays < 30) return `${diffDays}d ago`;
  const months = Math.floor(diffDays / 30);
  if (months < 12) return `${months}mo ago`;
  return formatDeterministicDate(iso);
}

export interface HeatmapSlot {
  index: number;
  col: number;
  row: number;
  dateKey: string;
  inWindow: boolean;
  monthLabel: string | null;
}

/**
 * Builds a Monday-first 53 x 7 CSS-grid (371 slots) with strictly 365 in-window days
 * ending on the Asia/Dhaka calendar day of `referenceIso`.
 */
export function buildHeatmapSlots(referenceIso: string): HeatmapSlot[] {
  const endKey = toDhakaDateKey(referenceIso);
  const [ey, em, ed] = endKey.split('-').map(Number);
  const endUtc = Date.UTC(ey ?? 2026, (em ?? 1) - 1, ed ?? 1);
  const windowStartUtc = endUtc - 364 * DAY_MS;

  // Compute Monday-first weekday index (0 = Mon .. 6 = Sun)
  const startDow = new Date(windowStartUtc).getUTCDay();
  const mondayOffset = (startDow + 6) % 7;
  const gridStartUtc = windowStartUtc - mondayOffset * DAY_MS;

  const slots: HeatmapSlot[] = [];
  let lastLabeledMonth = -1;
  let lastLabeledCol = -3;

  for (let i = 0; i < 371; i++) {
    const slotUtc = gridStartUtc + i * DAY_MS;
    const d = new Date(slotUtc);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const day = d.getUTCDate();
    const dateKey = `${y}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const inWindow = slotUtc >= windowStartUtc && slotUtc <= endUtc;
    const col = Math.floor(i / 7);
    const row = i % 7;

    let monthLabel: string | null = null;
    if (inWindow && row === 0 && m !== lastLabeledMonth && col - lastLabeledCol >= 2) {
      monthLabel = MONTHS[m] ?? null;
      lastLabeledMonth = m;
      lastLabeledCol = col;
    }

    slots.push({ index: i, col, row, dateKey, inWindow, monthLabel });
  }

  return slots;
}
