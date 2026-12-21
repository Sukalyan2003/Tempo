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

  it('gives each task the deadline from its own clause of a one-sentence note', async () => {
    const execute = vi.fn(async (call: any) => ({ ok: true, data: { iso: '2026-11-20T17:00:00+00:00', interpretation: call.arguments.phrase, confidence: 0.9 } }));
    const source = 'Pay the electricity bill by Friday, finish the biology report for Monday morning, and buy groceries tonight.';
    const drafts = ['Pay the electricity bill', 'Finish the biology report', 'Buy groceries'].map((title) => ({ ...task, title, deadline: undefined, dueDate: undefined }));
    const result = await reconcileTaskDeadlines(drafts, '2026-11-14T12:00:00+00:00', 'UTC', source, execute);
    expect(result.tasks.map((item) => item.deadline)).toEqual(['Friday', 'Monday morning', 'tonight']);
    expect(execute.mock.calls.map(([call]) => call.arguments.phrase)).toEqual(['Friday', 'Monday morning', 'tonight']);
  });

  it('keeps the clock time said in the same clause as the day (owner note, 21 Dec 2026)', async () => {
    const execute = vi.fn(async (call: any) => ({ ok: true, data: { iso: '2026-12-22T10:30:00+05:30', interpretation: call.arguments.phrase, confidence: 0.95 } }));
    const source = "I need to figure out two different plans with my friends, each group going to a different restaurant. Then i also have a meeting with my boss tomorrow morning after 10:30. Then on wednesday evening i need to finally make the hot chocolate with strawberries that i've been procrastinating on.";
    const drafts = ['Plan two restaurant outings with friends', 'Attend meeting with boss', 'Make hot chocolate with strawberries'].map((title) => ({ ...task, title, deadline: undefined, dueDate: undefined }));
    const result = await reconcileTaskDeadlines(drafts, '2026-12-21T22:40:00+05:30', 'Asia/Calcutta', source, execute);
    expect(execute.mock.calls.map(([call]) => call.arguments.phrase)).toEqual(['tomorrow morning after 10:30', 'wednesday evening']);
    expect(result.tasks[0].deadline).toBeUndefined();
  });

  it('drops a date the model invented when the note names none (owner note, 21 Dec 2026)', async () => {
    const execute = vi.fn();
    const invented = { ...task, title: 'Daily Noon Commitment', deadline: undefined, dueDate: '2026-12-22T12:00:00.000Z' };
    const result = await reconcileTaskDeadlines([invented], '2026-12-21T22:40:00+05:30', 'Asia/Calcutta', 'Add a fixed committment every day', execute);
    expect(result.tasks[0]).not.toHaveProperty('dueDate');
    expect(result.warnings[0]).toContain('date your note does not say');
    expect(execute).not.toHaveBeenCalled();
  });

  it('reads noon and calendar dates from the note', async () => {
    const execute = vi.fn(async (call: any) => ({ ok: true, data: { iso: '2026-12-27T12:00:00+05:30', interpretation: call.arguments.phrase, confidence: 0.95 } }));
    const drafts = ['Lunch with Asha', 'Pay rent', 'Book tickets'].map((title) => ({ ...task, title, deadline: undefined, dueDate: undefined }));
    await reconcileTaskDeadlines(drafts, '2026-12-21T22:40:00+05:30', 'Asia/Calcutta', 'Lunch with Asha tomorrow at noon, pay rent by the 1st, book tickets for my 2nd trip.', execute);
    expect(execute.mock.calls.map(([call]) => call.arguments.phrase)).toEqual(['tomorrow at noon', '1st']);
  });

  it('does not guess a deadline for a task whose clause has none', async () => {
    const execute = vi.fn(async () => ({ ok: true, data: { iso: '2026-11-20T17:00:00+00:00', interpretation: 'x', confidence: 0.9 } }));
    const drafts = ['Pay rent', 'Call the plumber', 'Water the plants'].map((title) => ({ ...task, title, deadline: undefined, dueDate: undefined }));
    const result = await reconcileTaskDeadlines(drafts, '2026-11-14T12:00:00+00:00', 'UTC', 'Pay rent by Friday, call the plumber tomorrow and water the plants.', execute);
    expect(result.tasks.map((item) => item.deadline)).toEqual(['Friday', 'tomorrow', undefined]);
  });

  it('reports a date tool that is not running once, not once per task', async () => {
    const { AiProviderError } = await import('../../server/aiProvider');
    const execute = vi.fn().mockRejectedValue(new AiProviderError('CAPABILITY_UNAVAILABLE', 'The optional local tool service is not running.'));
    const result = await reconcileTaskDeadlines([task, { ...task, title: 'Second' }], '2026-07-18T12:00:00+00:00', 'UTC', undefined, execute);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('date tool is not running');
    expect(result.tasks.every((item) => !('dueDate' in item))).toBe(true);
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

  it('explains which wording could not become a date when moving a task', async () => {
    const { AiProviderError } = await import('../../server/aiProvider');
    const execute = vi.fn().mockRejectedValue(new AiProviderError('INVALID_INPUT', 'supported phrases are a future clock time, today, tonight, tomorrow', 400));
    await expect(reconcileAgentActionDates([{ name: 'rescheduleTask', args: { taskId: '1', deadline: 'in a fortnight' } }], '2026-08-02T16:00:00+00:00', 'UTC', execute))
      .rejects.toThrow('Tempo could not turn "in a fortnight" into a date, so nothing was changed. It understands a future clock time');
  });

  it('replaces a bulk agent deadline phrase with the deterministic resolution', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { iso: '2026-08-02T18:30:00+00:00', interpretation: 'Sunday 2026-08-02 18:30 UTC', confidence: 0.95 } });
    const calls = await reconcileAgentActionDates([
      { name: 'rescheduleTasks', args: { taskIds: ['1', '2', '3'], deadline: 'before 6:30 PM' } },
    ], '2026-08-02T16:00:00+00:00', 'UTC', execute);

    expect(calls).toEqual([{ name: 'rescheduleTasks', args: { taskIds: ['1', '2', '3'], newDueDate: '2026-08-02T18:30:00+00:00' } }]);
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ arguments: { phrase: 'before 6:30 PM', now: '2026-08-02T16:00:00+00:00', timezone: 'UTC' } }));
  });

  it('resolves a created task deadline from the user wording and never keeps a model-written date', async () => {
    const execute = vi.fn().mockResolvedValue({ ok: true, data: { iso: '2026-08-07T17:00:00+00:00', interpretation: 'Friday', confidence: 0.9 } });
    const calls = await reconcileAgentActionDates([
      { name: 'createTask', args: { title: 'Pay the bill', deadline: ' by Friday ', dueDate: '2031-01-01T00:00:00Z' } },
      { name: 'createTask', args: { title: 'No deadline given', dueDate: '2031-01-01T00:00:00Z', priority: 'Low' } },
    ], '2026-08-02T16:00:00+00:00', 'UTC', execute);

    expect(calls).toEqual([
      { name: 'createTask', args: { title: 'Pay the bill', dueDate: '2026-08-07T17:00:00+00:00' } },
      { name: 'createTask', args: { title: 'No deadline given', priority: 'Low' } },
    ]);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ arguments: { phrase: 'by Friday', now: '2026-08-02T16:00:00+00:00', timezone: 'UTC' } }));
  });

  it('keeps unresolved deadline wording on a created task instead of guessing a date', async () => {
    for (const execute of [vi.fn().mockRejectedValue(new Error('tool service down')), vi.fn().mockResolvedValue({ ok: false, error: 'unsupported phrase' })]) {
      const calls = await reconcileAgentActionDates([
        { name: 'createTask', args: { title: 'Plan the trip', deadline: 'sometime after the rains', dueDate: '2031-01-01T00:00:00Z' } },
      ], '2026-08-02T16:00:00+00:00', 'UTC', execute);
      expect(calls).toEqual([{ name: 'createTask', args: { title: 'Plan the trip', deadline: 'sometime after the rains' } }]);
    }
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
