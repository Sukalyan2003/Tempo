import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DailyPlanner } from '../components/DailyPlanner';
import { ToastProvider } from '../components/ToastContext';

describe('DailyPlanner fixed commitments', () => {
  it('persists a commitment, sends it to scheduling, and displays it in the timeline', async () => {
    localStorage.clear();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      result: [{ timeFrame: '21:30–22:00', taskId: 'podcast', taskTitle: 'Work on podcast', advice: 'Choose the next concrete step.' }],
      warnings: [],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    render(
      <ToastProvider>
        <DailyPlanner tasks={[{ id: 'podcast', title: 'Work on podcast', priority: 'Medium', urgency: 5, subtasks: [] }]} />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText('Fixed commitments'));
    fireEvent.change(screen.getByLabelText('Commitment title'), { target: { value: 'Evening class' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add fixed commitment' }));

    expect(screen.getAllByText('Evening class')).toHaveLength(2);
    expect(screen.getByText('Reserved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Auto-plan day' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const request = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      fixedCommitments: [{ title: 'Evening class', start: '20:30', end: '21:30' }],
    });
    expect(await screen.findByText('21:30–22:00')).toBeInTheDocument();
  });
});
