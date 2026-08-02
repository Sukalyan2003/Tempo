function sameLocalDay(left: Date, right: Date): boolean {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

export function formatTaskDueDate(value: string, now = new Date()): string | undefined {
  const due = new Date(value);
  if (!Number.isFinite(due.getTime())) return undefined;

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const time = due.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameLocalDay(due, now)) return `today at ${time}`;
  if (sameLocalDay(due, tomorrow)) return `tomorrow at ${time}`;
  return due.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
