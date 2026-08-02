// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { buildDeterministicSchedule, currentMinuteInTimezone, reconcileAgentActionDates, reconcileTaskDeadlines } from '../../server/deterministic';

const task = { title: 'Submit report', priority: 'High' as const, deadline: 'next friday evening', dueDate: '2099-01-01T00:00:00Z', urgency: 9, subtasks: [] };

describe('deterministic AI reconciliation', () => {
  it('replaces a model date with the resolver interpretation', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { iso: '2026-07-24T18:00:00+00:00', interpretation: 'Friday 2026-07-24 18:00 UTC', confidence: 0.9 } });
    const result = await reconcileTaskDeadlines([task], '2026-07-18T12:00:00+00:00', 'UTC', undefined, execute);
    expect(result.tasks[0].dueDate).toBe('2026-07-24T18:00:00+00:00');
    expect(result.warnings).toEqual([]);
  });

  it('removes an unverified relative date when the resolver is unavailable', async () => {
    const execute = vi.fn().mockRejectedValue(new Error('service unavailable'));
    const result = await reconcileTaskDeadlines([task], '2026-07-18T12:00:00+00:00', 'UTC', undefined, execute);
    expect(result.tasks[0].dueDate).toBeUndefined();
    expect(result.warnings).toHaveLength(1);
  });

  it('treats an explicit absolute deadline as authoritative', async () => {
    const execute = vi.fn();
    const result = await reconcileTaskDeadlines([{ ...task, deadline: '2026-07-25T17:00:00Z' }], '2026-07-18T12:00:00+00:00', 'UTC', undefined, execute);
    expect(result.tasks[0].dueDate).toBe('2026-07-25T17:00:00Z');
    expect(execute).not.toHaveBeenCalled();
  });

  it('does not trust a model-converted date when the source used an unsupported relative phrase', async () => {
    const execute = vi.fn().mockRejectedValue(new Error('unsupported phrase'));
    const converted = { ...task, title: 'Review the architecture in two weeks', deadline: '2026-08-01T17:00:00Z', dueDate: '2026-08-01T17:00:00Z' };
    const result = await reconcileTaskDeadlines([converted], '2026-07-18T12:00:00+00:00', 'UTC', 'Review the architecture in two weeks.', execute);
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ arguments: expect.objectContaining({ phrase: 'in two weeks' }) }));
    expect(result.tasks[0]).toMatchObject({ title: 'Review the architecture', deadline: 'in two weeks' });
    expect(result.tasks[0]).not.toHaveProperty('dueDate');
    expect(result.warnings[0]).toContain("Could not safely resolve 'in two weeks'");
  });

  it('replaces a bulk agent deadline phrase with the deterministic resolution', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { iso: '2026-08-02T18:30:00+00:00', interpretation: 'Sunday 2026-08-02 18:30 UTC', confidence: 0.95 } });
    const calls = await reconcileAgentActionDates([
      { name: 'rescheduleTasks', args: { taskIds: ['1', '2', '3'], deadline: 'before 6:30 PM' } },
    ], '2026-08-02T16:00:00+00:00', 'UTC', execute);

    expect(calls).toEqual([{ name: 'rescheduleTasks', args: { taskIds: ['1', '2', '3'], newDueDate: '2026-08-02T18:30:00+00:00' } }]);
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ arguments: { phrase: 'before 6:30 PM', now: '2026-08-02T16:00:00+00:00', timezone: 'UTC' } }));
  });

  it('maps only feasible deterministic blocks back to known tasks', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { blocks: [{ taskId: 'task-1', taskTitle: 'ignored tool title', start: '09:00', end: '09:45' }], unscheduledTaskIds: [] } });
    const result = await buildDeterministicSchedule({ tasks: [{ id: 'task-1', title: 'Write tests', urgency: 8, subtasks: [{ title: 'Cases', estimatedMinutes: 45 }] }] }, {}, execute);
    expect(result.blocks).toEqual([{ timeFrame: '09:00–09:45', taskId: 'task-1', taskTitle: 'Write tests', advice: 'Start with: Cases.' }]);
    expect(result.warnings).toEqual([]);
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ name: 'schedule.build.v1' }));
  });

  it('rounds the current local time up to the next ten-minute planning slot', () => {
    expect(currentMinuteInTimezone(new Date('2026-08-02T12:07:00Z'), 'Asia/Kolkata')).toBe(17 * 60 + 40);
    expect(() => currentMinuteInTimezone(new Date('2026-08-02T12:07:00Z'), 'Invalid/Timezone')).toThrowError(expect.objectContaining({ code: 'INVALID_INPUT' }));
  });

  it('passes fixed commitments to the scheduler and accepts only non-overlapping work', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { blocks: [{ taskId: 'podcast', start: '21:30', end: '22:00' }], unscheduledTaskIds: [] } });
    const result = await buildDeterministicSchedule({
      tasks: [{ id: 'podcast', title: 'Work on podcast' }],
      fixedCommitments: [{ id: 'class', title: 'Evening class', start: '20:30', end: '21:30' }],
    }, { startHour: 9, startMinute: 20 * 60 + 10, endHour: 23 }, execute);

    expect(result.blocks[0].timeFrame).toBe('21:30–22:00');
    expect(result.appliedFixedCommitmentIds).toEqual(['class']);
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ arguments: expect.objectContaining({ fixedCommitments: [{ id: 'class', title: 'Evening class', start: '20:30', end: '21:30' }] }) }));
  });

  it('rejects scheduler output that overlaps a fixed commitment', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { blocks: [{ taskId: 'podcast', start: '20:10', end: '20:40' }], unscheduledTaskIds: [] } });
    await expect(buildDeterministicSchedule({
      tasks: [{ id: 'podcast', title: 'Work on podcast' }],
      fixedCommitments: [{ id: 'class', title: 'Evening class', start: '20:30', end: '21:30' }],
    }, { startHour: 9, startMinute: 20 * 60 + 10, endHour: 23 }, execute)).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  });

  it('warns when work does not fit instead of silently dropping it', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { blocks: [], unscheduledTaskIds: ['task-1'] } });
    const result = await buildDeterministicSchedule({ tasks: [{ id: 'task-1', title: 'Long task' }] }, {}, execute);
    expect(result.blocks).toEqual([]);
    expect(result.warnings[0]).toContain('1 task did not fit');
  });
});
