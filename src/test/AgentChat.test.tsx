import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AgentChat } from '../components/AgentChat';
import { ToastProvider } from '../components/ToastContext';

describe('AgentChat', () => {
  it('previews all targets in a bulk reschedule and waits for approval', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        calls: [{ name: 'rescheduleTasks', args: { taskIds: ['1', '2', '3'], newDueDate: '2026-08-02T18:30:00Z' } }],
      }),
    });
    const execute = vi.fn();
    const tasks = ['Report', 'Presentation', 'Application'].map((title, index) => ({
      id: String(index + 1), title, priority: 'High' as const, urgency: 9, subtasks: [], createdAt: '2026-08-01T00:00:00Z',
    }));

    render(
      <ToastProvider>
        <AgentChat tasks={tasks} onExecuteAgentActions={execute} onPlanDay={vi.fn()} />
      </ToastProvider>
    );

    fireEvent.change(screen.getByPlaceholderText(/e\.g\./i), { target: { value: 'All urgent tasks must be worked on before 6:30 PM' } });
    fireEvent.click(screen.getByRole('button', { name: /send command/i }));

    expect(await screen.findByText(/Reschedule Report, Presentation, Application to/i)).toBeInTheDocument();
    expect(execute).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/Approve All/i));
    expect(execute).toHaveBeenCalledWith([{ name: 'rescheduleTasks', args: { taskIds: ['1', '2', '3'], newDueDate: '2026-08-02T18:30:00Z' } }]);
  });

  it('shows an explanatory answer while holding accompanying mutations for approval', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        calls: [
          { name: 'rescheduleTask', args: { taskId: 'task-1', newDueDate: '2026-08-07T17:00:00Z' } },
          { name: 'answer', args: { message: 'I propose moving the report to Friday.' } },
        ],
      }),
    });
    const execute = vi.fn();

    render(
      <ToastProvider>
        <AgentChat
          tasks={[{ id: 'task-1', title: 'Report', priority: 'High', urgency: 9, subtasks: [], createdAt: '2026-08-01T00:00:00Z' }]}
          onExecuteAgentActions={execute}
          onPlanDay={vi.fn()}
        />
      </ToastProvider>
    );

    fireEvent.change(screen.getByPlaceholderText(/e\.g\./i), { target: { value: 'Move the report and explain' } });
    fireEvent.click(screen.getByRole('button', { name: /send command/i }));

    expect(await screen.findByText('I propose moving the report to Friday.')).toBeInTheDocument();
    expect(screen.getByText(/Tempo proposes the following actions/i)).toBeInTheDocument();
    expect(execute).not.toHaveBeenCalled();
  });

  it('formats a structured answer instead of displaying raw JSON', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        calls: [{ name: 'answer', args: { message: '{"answer":"Start with the report."}' } }],
      }),
    });

    render(
      <ToastProvider>
        <AgentChat tasks={[]} onExecuteAgentActions={vi.fn()} onPlanDay={vi.fn()} />
      </ToastProvider>
    );

    fireEvent.change(screen.getByPlaceholderText(/e\.g\./i), { target: { value: 'What should I do?' } });
    fireEvent.click(screen.getByRole('button', { name: /send command/i }));

    expect(await screen.findByText('Answer:')).toBeInTheDocument();
    expect(screen.getByText('Start with the report.')).toBeInTheDocument();
    expect(screen.queryByText(/"answer"/)).not.toBeInTheDocument();
  });

  it('holds multi-action results pending until approval, not calling reducer beforehand', async () => {
    // Mock fetch to return a mutative action
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        calls: [
          { name: 'createTask', args: { title: 'First task' } },
          { name: 'createTask', args: { title: 'Second task' } }
        ]
      })
    });

    const mockExecute = vi.fn();
    const mockPlanDay = vi.fn();

    render(
      <ToastProvider>
        <AgentChat tasks={[]} onExecuteAgentActions={mockExecute} onPlanDay={mockPlanDay} />
      </ToastProvider>
    );

    // Send a prompt
    const input = screen.getByPlaceholderText(/e\.g\./i);
    fireEvent.change(input, { target: { value: 'Create two tasks' } });
    fireEvent.click(screen.getByRole('button', { name: /send command/i }));

    // Wait for the API to resolve and pending UI to show
    await waitFor(() => {
      expect(screen.getByText(/Tempo proposes the following actions/i)).toBeInTheDocument();
    });

    // The execute callback should NOT have been called yet!
    expect(mockExecute).not.toHaveBeenCalled();

    // Now approve it
    fireEvent.click(screen.getByText(/Approve All/i));

    // Now it should be called
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(mockExecute).toHaveBeenCalledWith([
      { name: 'createTask', args: { title: 'First task' } },
      { name: 'createTask', args: { title: 'Second task' } }
    ]);
  });
});
