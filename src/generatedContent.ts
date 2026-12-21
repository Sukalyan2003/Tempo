const HIDDEN_METADATA_KEYS = new Set([
  'deadline',
  'dueDate',
  'priority',
  'status',
  'urgency',
]);

function label(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (character) => character.toUpperCase());
}

function scalar(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

function renderValue(value: unknown, hideTaskMetadata: boolean, depth = 0): string[] {
  const direct = scalar(value);
  if (direct) return [direct];

  if (Array.isArray(value)) {
    return value.flatMap((item, index) => {
      const itemValue = scalar(item);
      if (itemValue) return [`- ${itemValue}`];

      const object = item && typeof item === 'object' ? item as Record<string, unknown> : undefined;
      if (!object) return [];
      const heading = scalar(object.action) || scalar(object.title) || scalar(object.name) || `Item ${index + 1}`;
      const details = Object.entries(object)
        .filter(([key]) => !['action', 'title', 'name'].includes(key) && (!hideTaskMetadata || !HIDDEN_METADATA_KEYS.has(key)))
        .flatMap(([key, nested]) => {
          const rendered = renderValue(nested, hideTaskMetadata, depth + 1);
          if (rendered.length === 0) return [];
          if (Array.isArray(nested)) return [`**${label(key)}**`, ...rendered];
          return [`**${label(key)}:** ${rendered.join(' ')}`];
        });
      return [`${'#'.repeat(Math.min(depth + 2, 6))} ${heading}`, ...details];
    });
  }

  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    const titleKey = ['artifact', 'title', 'heading', 'name'].find((key) => scalar(object[key]));
    const lines = titleKey ? [`${'#'.repeat(Math.min(depth + 1, 6))} ${scalar(object[titleKey])}`] : [];
    for (const [key, nested] of Object.entries(object)) {
      if (key === titleKey || (hideTaskMetadata && HIDDEN_METADATA_KEYS.has(key))) continue;
      const rendered = renderValue(nested, hideTaskMetadata, depth + 1);
      if (rendered.length === 0) continue;
      if (Array.isArray(nested) || (nested && typeof nested === 'object')) {
        if (key !== 'subtasks' && key !== 'items') lines.push(`${'#'.repeat(Math.min(depth + 2, 6))} ${label(key)}`);
        lines.push(...rendered);
      } else {
        lines.push(`**${label(key)}:** ${rendered.join(' ')}`);
      }
    }
    return lines;
  }

  return [];
}

export function formatGeneratedContent(raw: string, options: { hideTaskMetadata?: boolean } = {}): string {
  const trimmed = raw.trim();
  const jsonText = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return raw;
  }

  const rendered = renderValue(parsed, Boolean(options.hideTaskMetadata)).filter((line, index, lines) => line !== lines[index - 1]);
  return rendered.length > 0 ? rendered.join('\n\n') : raw;
}

// Models often copy machine timestamps ("2026-11-16T21:00:00+05:30") into prose.
// They are rewritten as the reader's local date and time; nothing else is changed.
const ISO_TIMESTAMP = /\b(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?\b/g;

export function readableTimestamps(text: string): string {
  return text.replace(ISO_TIMESTAMP, (match, date, time, zone) => {
    const parsed = new Date(zone ? match : `${date}T${time}`);
    if (!Number.isFinite(parsed.getTime())) return match;
    return parsed.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  });
}
