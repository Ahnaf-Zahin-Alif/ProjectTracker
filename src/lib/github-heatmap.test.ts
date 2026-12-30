import { describe, expect, it } from 'vitest';
import { parseGitHubContributionsHtml } from './github-heatmap';

describe('parseGitHubContributionsHtml', () => {
  it('parses zero, singular, plural, and comma-formatted GitHub contribution tooltips', () => {
    const html = `
      <table>
        <tbody>
          <tr>
            <td data-date="2026-10-11" id="contribution-day-component-0-41" data-level="2"></td>
            <td data-date="2026-11-16" id="contribution-day-component-1-46" data-level="1"></td>
            <td data-date="2026-11-23" id="contribution-day-component-1-47" data-level="4"></td>
            <td data-date="2026-12-01" id="contribution-day-component-2-48" data-level="0"></td>
          </tr>
        </tbody>
      </table>
      <tool-tip for="contribution-day-component-0-41">4 contributions on October 11th.</tool-tip>
      <tool-tip for="contribution-day-component-1-46">1 contribution on November 16th.</tool-tip>
      <tool-tip for="contribution-day-component-1-47">9 contributions on November 23rd.</tool-tip>
      <tool-tip for="contribution-day-component-2-48">No contributions on December 1st.</tool-tip>
    `;

    const result = parseGitHubContributionsHtml(html);
    expect(result.source).toBe('github');
    expect(result.totalContributions).toBe(14);
    expect(result.heatmap).toEqual({
      '2026-10-11': { code: 4, note: 0, total: 4 },
      '2026-11-16': { code: 1, note: 0, total: 1 },
      '2026-11-23': { code: 9, note: 0, total: 9 }
    });
  });

  it('returns empty heatmap on empty or malformed HTML', () => {
    const result = parseGitHubContributionsHtml('<div>nothing here</div>');
    expect(result.totalContributions).toBe(0);
    expect(result.heatmap).toEqual({});
  });
});
