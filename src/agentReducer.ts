export function applyAgentActions(tasks: any[], actions: any[]) {
  const newTasks = [...tasks];
  const completedTaskIds = new Set<string>();

  actions.forEach(action => {
    if (action.name === 'createTask') {
      const { title, priority, dueDate, urgency, deadline } = action.args;
      newTasks.push({
        id: crypto.randomUUID(),
        title,
        priority: priority || 'Medium',
        dueDate: dueDate || null,
        // Deadline wording the resolver could not turn into a date is kept as text.
        ...(typeof deadline === 'string' && deadline.trim() && !dueDate ? { deadline: deadline.trim() } : {}),
        urgency: urgency || 5,
        subtasks: [],
        createdAt: new Date().toISOString(),
        lastTouched: new Date().toISOString()
      });
    } else if (action.name === 'rescheduleTask') {
      const { taskId, newDueDate } = action.args;
      const idx = newTasks.findIndex(t => t.id === taskId);
      if (idx !== -1) {
        newTasks[idx] = { 
          ...newTasks[idx], 
          dueDate: newDueDate, 
          deadline: undefined,
          lastTouched: new Date().toISOString() 
        };
      }
    } else if (action.name === 'rescheduleTasks') {
      const { taskIds, newDueDate } = action.args;
      const selectedIds = new Set(taskIds);
      const touchedAt = new Date().toISOString();
      newTasks.forEach((task, idx) => {
        if (selectedIds.has(task.id)) newTasks[idx] = { ...task, dueDate: newDueDate, deadline: undefined, lastTouched: touchedAt };
      });
    } else if (action.name === 'setPriority') {
      const { taskId, priority } = action.args;
      const idx = newTasks.findIndex(t => t.id === taskId);
      if (idx !== -1) {
        newTasks[idx] = { 
          ...newTasks[idx], 
          priority, 
          lastTouched: new Date().toISOString() 
        };
      }
    } else if (action.name === 'completeTask') {
      const { taskId } = action.args;
      // We don't remove it here, we just mark it for completion. The caller (App.tsx)
      // will handle moving it to done.
      const idx = newTasks.findIndex(t => t.id === taskId);
      if (idx !== -1) {
        completedTaskIds.add(taskId);
      }
    }
  });

  return { newTasks, completedTaskIds: Array.from(completedTaskIds) };
}
