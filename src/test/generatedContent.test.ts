import { describe, expect, it } from 'vitest';
import { formatGeneratedContent } from '../generatedContent';

describe('formatGeneratedContent', () => {
  it('turns a structured task artifact into readable Markdown without model-generated task metadata', () => {
    const raw = JSON.stringify({
      artifact: 'Quick Start Guide: Organize Desk Drawer',
      subtasks: [
        {
          action: 'Empty out all items',
          steps: ['Open the drawer fully.', 'Place every item on a clean surface.'],
          dueDate: '2023-10-05T00:00:00Z',
        },
      ],
      priority: 'High',
      deadline: 'in 2 hours',
    });

    const formatted = formatGeneratedContent(raw, { hideTaskMetadata: true });

    expect(formatted).toContain('# Quick Start Guide: Organize Desk Drawer');
    expect(formatted).toContain('## Empty out all items');
    expect(formatted).toContain('- Open the drawer fully.');
    expect(formatted).not.toContain('{');
    expect(formatted).not.toContain('2023-10-05');
    expect(formatted).not.toContain('Priority');
  });

  it('handles fenced JSON and leaves ordinary Markdown unchanged', () => {
    expect(formatGeneratedContent('```json\n{"answer":"Start with the report."}\n```')).toBe('**Answer:** Start with the report.');
    expect(formatGeneratedContent('## Start here\n\nWrite the outline.')).toBe('## Start here\n\nWrite the outline.');
  });
});

describe('readable timestamps', () => {
  it('rewrites machine timestamps in prose and leaves other text alone', async () => {
    const { readableTimestamps } = await import('../generatedContent');
    const out = readableTimestamps('Due 2026-11-16T21:00:00+05:30 and 2026-11-20T17:00:00.000Z; version 2026-11-16 stays.');
    expect(out).not.toMatch(/T21:00|T17:00/);
    expect(out).toContain('version 2026-11-16 stays.');
    expect(readableTimestamps('no dates here')).toBe('no dates here');
  });
});
