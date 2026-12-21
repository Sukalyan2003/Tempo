// Decides, without a model, what a message typed into Tempo's one chat box is:
// new things to do ("tasks": extracted, then reviewed before adding) or a
// question or instruction about the tasks already on the board ("agent").
// The user can always send a message the other way from the chat.

export type ChatRoute = 'tasks' | 'agent';

// Always about the board or a request for an answer.
const QUESTION = /^(what|which|when|where|why|who|whom|whose|how|should|shall|can|could|would|will|do|does|did|is|are|am|was|were|have|has|tell me|show me|list|summari[sz]e|explain|give me|remind me what|help me (decide|choose|prioriti[sz]e|plan))\b/i;
const BOARD_COMMAND = /^(please\s+)?(mark|reschedule|postpone|prioriti[sz]e|deprioriti[sz]e|plan (my|the|today'?s?) (day|schedule)|plan today|snooze|unsnooze)\b/i;
// Verbs that start a new task as often as they refer to an existing one
// ("finish the report by Friday" vs "finish the report" already on the board).
const AMBIGUOUS = /^(please\s+)?(move|complete|finish|set|change|push|delay|rename|cancel|drop|remove|delete|bump)\b/i;

const STOP = new Set(['the', 'and', 'for', 'with', 'my', 'a', 'an', 'to', 'of', 'on', 'in', 'by', 'at', 'this', 'that', 'it']);
const words = (text: string) => (text.toLowerCase().match(/[a-z0-9]+/g) || []).filter(word => word.length > 2 && !STOP.has(word));

// True when the message names a task already on the board: its whole title, or
// at least two of its distinctive words.
export function mentionsExistingTask(text: string, titles: string[]): boolean {
  const lower = text.toLowerCase();
  const said = new Set(words(text));
  return titles.some(title => {
    if (title.trim().length > 3 && lower.includes(title.toLowerCase())) return true;
    const own = words(title);
    const shared = own.filter(word => said.has(word)).length;
    return shared >= Math.min(2, own.length) && shared > 0;
  });
}

export function routeMessage(text: string, existingTitles: string[] = []): ChatRoute {
  const message = text.trim();
  if (!message) return 'tasks';
  if (/\?\s*$/.test(message) || QUESTION.test(message) || BOARD_COMMAND.test(message)) return 'agent';
  if (AMBIGUOUS.test(message) && mentionsExistingTask(message, existingTitles)) return 'agent';
  return 'tasks';
}
