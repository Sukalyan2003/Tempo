import { describe, expect, it } from 'vitest';
import { formatTaskDueDate } from '../taskDates';

describe('formatTaskDueDate', () => {
  it('labels same-day and next-day deadlines with their exact local time', () => {
    const now = new Date(2026, 7, 2, 16, 0);
    expect(formatTaskDueDate(new Date(2026, 7, 2, 18, 30).toISOString(), now)).toMatch(/^today at 6:30 PM$/i);
    expect(formatTaskDueDate(new Date(2026, 7, 3, 9, 15).toISOString(), now)).toMatch(/^tomorrow at 9:15 AM$/i);
  });

  it('rejects malformed dates', () => {
    expect(formatTaskDueDate('not-a-date')).toBeUndefined();
  });
});
