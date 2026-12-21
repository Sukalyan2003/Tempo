import { describe, expect, it } from 'vitest';
import { mentionsExistingTask, routeMessage } from '../chatRouting';

const board = ['Finalize Hackathon Submission', 'Call the DMV', 'Cancel gym membership', 'Organize desk drawer'];

describe('one chat box: deciding between new tasks and the board', () => {
  it.each([
    "What's most urgent?",
    'Which task should I do first',
    'Move Call the DMV to tomorrow',
    'Mark the desk drawer done',
    'Plan my day',
    'Reschedule the hackathon submission to Friday',
    'show me what is overdue',
    'Is anything due today?',
  ])('sends "%s" to the assistant', text => {
    expect(routeMessage(text, board)).toBe('agent');
  });

  it.each([
    'Pay the electricity bill by Friday, finish the biology report for Monday morning, and buy groceries tonight.',
    'Finish the biology report by Monday',
    'Set up the new router this weekend',
    'buy milk',
    'Cancel the newspaper subscription before the 20th',
    'Call mum tonight and book a dentist appointment',
  ])('treats "%s" as new tasks', text => {
    expect(routeMessage(text, board)).toBe('tasks');
  });

  it('decides ambiguous verbs by whether an existing task is named', () => {
    expect(routeMessage('Cancel gym membership today', board)).toBe('agent');
    expect(routeMessage('Cancel gym membership today', [])).toBe('tasks');
    expect(mentionsExistingTask('push the hackathon submission back', board)).toBe(true);
    expect(mentionsExistingTask('push the car to the garage', board)).toBe(false);
  });
});
