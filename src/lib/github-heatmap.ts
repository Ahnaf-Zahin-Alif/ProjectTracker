import type { HeatmapMap } from './dto';

export interface GitHubHeatmapResult {
  heatmap: HeatmapMap;
  totalContributions: number;
  source: 'github';
}

const VALID_USERNAME_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,38})$/;

/**
 * Parses GitHub's public /users/<login>/contributions HTML fragment
 * into our HeatmapMap (mapping each dateKey to { code, note: 0, total }).
 */
export function parseGitHubContributionsHtml(html: string): GitHubHeatmapResult {
  const idToDate = new Map<string, string>();
  const tdRe = /<td\b([^>]*\bdata-date="(\d{4}-\d{2}-\d{2})"[^>]*)>/gi;

  for (const match of html.matchAll(tdRe)) {
    const attrs = match[1] ?? '';
    const dateKey = match[2];
    if (!dateKey) continue;
    const idMatch = attrs.match(/\bid="([^"]+)"/i);
    if (idMatch?.[1]) {
      idToDate.set(idMatch[1], dateKey);
    }
  }

  const heatmap: HeatmapMap = {};
  let totalContributions = 0;

  const tooltipRe = /<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>([^<]*)<\/tool-tip>/gi;
  for (const match of html.matchAll(tooltipRe)) {
    const cellId = match[1];
    const text = (match[2] ?? '').trim();
    if (!cellId) continue;
    const dateKey = idToDate.get(cellId);
    if (!dateKey) continue;

    let count = 0;
    const numMatch = text.match(/^([\d,]+)\s+contribution/i);
    if (numMatch?.[1]) {
      count = Number.parseInt(numMatch[1].replace(/,/g, ''), 10);
      if (Number.isNaN(count) || count < 0) count = 0;
    }

    if (count > 0) {
      heatmap[dateKey] = { code: count, note: 0, total: count };
      totalContributions += count;
    }
  }

  return { heatmap, totalContributions, source: 'github' };
}

interface GraphQLCalendarResponse {
  data?: {
    user?: {
      contributionsCollection?: {
        contributionCalendar?: {
          totalContributions?: number;
          weeks?: Array<{
            contributionDays?: Array<{
              date?: string;
              contributionCount?: number;
            }>;
          }>;
        };
      };
    };
  };
}

async function fetchViaGraphQL(username: string, token: string): Promise<GitHubHeatmapResult | null> {
  const query = `
    query($login: String!) {
      user(login: $login) {
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
              }
            }
          }
        }
      }
    }
  `;

  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'now-ahnaf-heatmap/3.1'
    },
    body: JSON.stringify({ query, variables: { login: username } }),
    next: { revalidate: 3600 }
  });

  if (!res.ok) return null;
  const json = (await res.json()) as GraphQLCalendarResponse;
  const calendar = json.data?.user?.contributionsCollection?.contributionCalendar;
  if (!calendar?.weeks) return null;

  const heatmap: HeatmapMap = {};
  let sum = 0;
  for (const week of calendar.weeks) {
    for (const day of week.contributionDays ?? []) {
      const dateKey = day.date;
      const count = day.contributionCount ?? 0;
      if (dateKey && count > 0) {
        heatmap[dateKey] = { code: count, note: 0, total: count };
        sum += count;
      }
    }
  }

  return {
    heatmap,
    totalContributions: calendar.totalContributions ?? sum,
    source: 'github'
  };
}

async function fetchViaPublicHtml(username: string): Promise<GitHubHeatmapResult | null> {
  const url = `https://github.com/users/${encodeURIComponent(username)}/contributions`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'now-ahnaf-heatmap/3.1',
      Accept: 'text/html'
    },
    next: { revalidate: 3600 }
  });

  if (!res.ok) return null;
  const html = await res.text();
  return parseGitHubContributionsHtml(html);
}

/**
 * Fetches the 365-day GitHub contribution heatmap for `username`.
 * Uses GraphQL when GITHUB_SYNC_TOKEN is set; otherwise falls back to GitHub's public HTML fragment.
 * Returns null cleanly on network/API failure.
 */
export async function fetchGitHubContributionHeatmap(
  username: string
): Promise<GitHubHeatmapResult | null> {
  const login = username.trim();
  if (!VALID_USERNAME_RE.test(login)) return null;

  try {
    const token = process.env.GITHUB_SYNC_TOKEN?.trim();
    if (token) {
      const gql = await fetchViaGraphQL(login, token);
      if (gql) return gql;
    }
    return await fetchViaPublicHtml(login);
  } catch {
    return null;
  }
}
