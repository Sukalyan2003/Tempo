import { describe, expect, it } from 'vitest';
import { formatDailyBrief } from '../dailyBrief';

describe('formatDailyBrief', () => {
  it('turns a local-model JSON brief into readable Markdown', () => {
    const raw = JSON.stringify({ localTaskBrief: {
      atRiskDeadlines: [{ taskTitle: 'Finalize submission', dueDate: '2026-07-18T17:00:00Z', priority: 'High', urgency: 13, subtasks: ['Record demo', 'Submit project'] }],
      nextActions: [{ action: 'Record the video demo', estimatedMinutes: 30 }],
    } });
    const result = formatDailyBrief(raw);
    expect(result).toContain('## At-risk deadlines');
    expect(result).toContain('**Finalize submission** - Due 2026-07-18 · High priority');
    expect(result).toContain('1. Record the video demo (30 min)');
    expect(result).not.toContain('localTaskBrief');
    expect(result).not.toContain('urgency');
  });

  it('leaves an ordinary Markdown brief unchanged', () => {
    const markdown = '## Today\n\n- Start the report';
    expect(formatDailyBrief(markdown)).toBe(markdown);
  });
});
