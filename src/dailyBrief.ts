function asObject(value: unknown): Record<string, any> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : undefined;
}

function shortDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return undefined;
  return value.slice(0, 10);
}

export function formatDailyBrief(raw: string): string {
  const trimmed = raw.trim();
  const jsonText = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed: unknown;
  try { parsed = JSON.parse(jsonText); } catch { return raw; }
  const root = asObject(parsed);
  const brief = asObject(root?.localTaskBrief) || root;
  if (!brief) return raw;
  if (typeof root?.localTaskBrief === 'string') return root.localTaskBrief;

  const deadlines = Array.isArray(brief.atRiskDeadlines) ? brief.atRiskDeadlines.map(asObject).filter(Boolean) as Record<string, any>[] : [];
  const actions = Array.isArray(brief.nextActions) ? brief.nextActions.map(asObject).filter(Boolean) as Record<string, any>[] : [];
  if (deadlines.length === 0 && actions.length === 0) return raw;

  const sections: string[] = [];
  if (deadlines.length > 0) {
    const items = deadlines.map((item) => {
      const title = typeof item.taskTitle === 'string' ? item.taskTitle : 'At-risk task';
      const details = [shortDate(item.dueDate) ? `Due ${shortDate(item.dueDate)}` : undefined, typeof item.priority === 'string' ? `${item.priority} priority` : undefined].filter(Boolean).join(' · ');
      const subtasks = Array.isArray(item.subtasks) ? item.subtasks.filter((step: unknown) => typeof step === 'string' && step.trim()).join('; ') : '';
      return `- **${title}**${details ? ` - ${details}` : ''}${subtasks ? `\n  - Next steps: ${subtasks}` : ''}`;
    });
    sections.push(`## At-risk deadlines\n\n${items.join('\n')}`);
  }
  if (actions.length > 0) {
    const items = actions.map((item, index) => {
      const action = typeof item.action === 'string' ? item.action : 'Review the next task';
      const estimate = Number.isFinite(item.estimatedMinutes) ? ` (${item.estimatedMinutes} min)` : '';
      return `${index + 1}. ${action}${estimate}`;
    });
    sections.push(`## Next actions\n\n${items.join('\n')}`);
  }
  return sections.join('\n\n');
}
