import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DailyBrief } from '../components/DailyBrief';

const tasks = [{ id: 'one', title: 'Finish report', priority: 'High' as const, urgency: 9, subtasks: [] }];

describe('DailyBrief', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('does not start inference until the user requests it', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<DailyBrief tasks={tasks} />);
    expect(screen.getByRole('button', { name: 'Generate daily brief' })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('generates, formats, and caches a requested brief', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ result: JSON.stringify({ localTaskBrief: { nextActions: [{ action: 'Open the report', estimatedMinutes: 5 }] } }) }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    render(<DailyBrief tasks={tasks} />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate daily brief' }));
    expect(await screen.findByText('Open the report (5 min)')).toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(localStorage.getItem('tempo_daily_brief') || 'null')).toMatchObject({ content: expect.stringContaining('Open the report') }));
  });
});
