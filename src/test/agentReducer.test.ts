import { describe, it, expect } from 'vitest';
import { applyAgentActions } from '../agentReducer';

describe('agentReducer', () => {
  it('handles createTask by generating uuid and defaults', () => {
    const { newTasks } = applyAgentActions([], [
      { name: 'createTask', args: { title: 'New Task' } }
    ]);
    expect(newTasks.length).toBe(1);
    expect(newTasks[0].id).toBeDefined();
    expect(newTasks[0].title).toBe('New Task');
    expect(newTasks[0].priority).toBe('Medium');
    expect(newTasks[0].urgency).toBe(5);
    expect(newTasks[0].subtasks).toEqual([]);
    expect(newTasks[0].dueDate).toBeNull();
  });

  it('keeps unresolved deadline wording on a created task and drops it once a date exists', () => {
    const { newTasks } = applyAgentActions([], [
      { name: 'createTask', args: { title: 'Plan the trip', deadline: ' sometime after the rains ' } },
      { name: 'createTask', args: { title: 'Pay the bill', dueDate: '2026-08-07T17:00:00+00:00', deadline: 'by Friday' } },
    ]);
    expect(newTasks[0]).toMatchObject({ dueDate: null, deadline: 'sometime after the rains' });
    expect(newTasks[1].dueDate).toBe('2026-08-07T17:00:00+00:00');
    expect(newTasks[1]).not.toHaveProperty('deadline');
  });

  it('handles rescheduleTask by updating the target task and skipping unknown', () => {
    const initialTasks = [
      { id: '1', title: 'Task 1', dueDate: null, deadline: 'after 9:30 PM' }
    ];
    const { newTasks } = applyAgentActions(initialTasks, [
      { name: 'rescheduleTask', args: { taskId: '1', newDueDate: '2025-01-01T00:00:00Z' } },
      { name: 'rescheduleTask', args: { taskId: 'non-existent', newDueDate: '2025-01-01T00:00:00Z' } }
    ]);
    expect(newTasks[0].dueDate).toBe('2025-01-01T00:00:00Z');
    expect(newTasks[0].deadline).toBeUndefined();
    expect(newTasks.length).toBe(1);
  });

  it('handles rescheduleTasks by updating every selected existing task', () => {
    const initialTasks = [
      { id: '1', title: 'Task 1', dueDate: null, deadline: 'after 9:30 PM' },
      { id: '2', title: 'Task 2', dueDate: null, deadline: 'after 9:30 PM' },
      { id: '3', title: 'Task 3', dueDate: null, deadline: 'after 9:30 PM' },
      { id: '4', title: 'Unselected', dueDate: null },
    ];

    const { newTasks } = applyAgentActions(initialTasks, [
      { name: 'rescheduleTasks', args: { taskIds: ['1', '2', '3'], newDueDate: '2026-08-02T18:30:00Z' } },
    ]);

    expect(newTasks.slice(0, 3).every(task => task.dueDate === '2026-08-02T18:30:00Z')).toBe(true);
    expect(newTasks.slice(0, 3).every(task => task.deadline === undefined)).toBe(true);
    expect(newTasks[3].dueDate).toBeNull();
  });

  it('handles completeTask by adding it to completedTaskIds and not deleting it immediately', () => {
    const initialTasks = [
      { id: '1', title: 'Task 1' }
    ];
    const { newTasks, completedTaskIds } = applyAgentActions(initialTasks, [
      { name: 'completeTask', args: { taskId: '1' } }
    ]);
    expect(newTasks.length).toBe(1);
    expect(completedTaskIds).toContain('1');
  });
});
