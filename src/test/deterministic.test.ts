// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { buildDeterministicSchedule, reconcileTaskDeadlines } from '../../server/deterministic';

const task = { title: 'Submit report', priority: 'High' as const, deadline: 'next friday evening', dueDate: '2099-01-01T00:00:00Z', urgency: 9, subtasks: [] };

describe('deterministic AI reconciliation', () => {
  it('replaces a model date with the resolver interpretation', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { iso: '2026-07-24T18:00:00+00:00', interpretation: 'Friday 2026-07-24 18:00 UTC', confidence: 0.9 } });
    const result = await reconcileTaskDeadlines([task], '2026-07-18T12:00:00+00:00', 'UTC', execute);
    expect(result.tasks[0].dueDate).toBe('2026-07-24T18:00:00+00:00');
    expect(result.warnings).toEqual([]);
  });

  it('removes an unverified relative date when the resolver is unavailable', async () => {
    const execute = vi.fn().mockRejectedValue(new Error('service unavailable'));
    const result = await reconcileTaskDeadlines([task], '2026-07-18T12:00:00+00:00', 'UTC', execute);
    expect(result.tasks[0].dueDate).toBeUndefined();
    expect(result.warnings).toHaveLength(1);
  });

  it('treats an explicit absolute deadline as authoritative', async () => {
    const execute = vi.fn();
    const result = await reconcileTaskDeadlines([{ ...task, deadline: '2026-07-25T17:00:00Z' }], '2026-07-18T12:00:00+00:00', 'UTC', execute);
    expect(result.tasks[0].dueDate).toBe('2026-07-25T17:00:00Z');
    expect(execute).not.toHaveBeenCalled();
  });

  it('maps only feasible deterministic blocks back to known tasks', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { blocks: [{ taskId: 'task-1', taskTitle: 'ignored tool title', start: '09:00', end: '09:45' }], unscheduledTaskIds: [] } });
    const result = await buildDeterministicSchedule({ tasks: [{ id: 'task-1', title: 'Write tests', urgency: 8, subtasks: [{ title: 'Cases', estimatedMinutes: 45 }] }] }, {}, execute);
    expect(result.blocks).toEqual([{ timeFrame: '09:00–09:45', taskId: 'task-1', taskTitle: 'Write tests', advice: expect.stringContaining('deterministically') }]);
    expect(result.warnings).toEqual([]);
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ name: 'schedule.build.v1' }));
  });

  it('warns when work does not fit instead of silently dropping it', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { blocks: [], unscheduledTaskIds: ['task-1'] } });
    const result = await buildDeterministicSchedule({ tasks: [{ id: 'task-1', title: 'Long task' }] }, {}, execute);
    expect(result.blocks).toEqual([]);
    expect(result.warnings[0]).toContain('1 task did not fit');
  });
});
