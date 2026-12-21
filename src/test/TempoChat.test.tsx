import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import App from '../App';
import * as ToastContext from '../components/ToastContext';

const send = (text: string) => {
  fireEvent.change(screen.getByLabelText('Message Tempo'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: /Send/ }));
};
const stored = () => JSON.parse(window.localStorage.getItem('tempo_tasks') || '[]');
const board = [{ id: 't1', title: 'Call the DMV', priority: 'Medium', urgency: 5, subtasks: ['Find registration'] }];

describe('one chat for notes, questions, changes, the brief and task guides', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.localStorage.setItem('tempo_tasks', JSON.stringify(board));
    vi.stubGlobal('Notification', { permission: 'denied' });
    vi.spyOn(ToastContext, 'useToast').mockReturnValue({ addToast: vi.fn() });
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('answers a question and applies a proposed change only after approval', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => url === '/api/ai/agent'
        ? { calls: [{ name: 'answer', args: { message: 'Call the DMV first.' } },
                    { name: 'rescheduleTask', args: { taskId: 't1', newDueDate: '2026-11-20T10:00:00.000Z' } }] }
        : {},
    }));
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    send('Move Call the DMV to Friday');
    expect(await screen.findByText('Call the DMV first.')).toBeInTheDocument();
    expect(screen.getByText(/Move "Call the DMV" to/)).toBeInTheDocument();
    expect(stored()[0].dueDate).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(stored()[0].dueDate).toBe('2026-11-20T10:00:00.000Z'));
    expect(screen.getByText('Approved and applied.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/ai/agent']);
  });

  it('can send the same message the other way', async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => url === '/api/ai/agent' ? { calls: [{ name: 'answer', args: { message: 'Noted.' } }] }
        : { result: [{ title: 'Groceries', priority: 'Low', urgency: 2, subtasks: [] }], warnings: [] },
    }));
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    send('buy groceries tonight');
    expect(await screen.findByText('Read as new tasks')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'ask instead' })[0]);
    expect(await screen.findByText('Noted.')).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/ai/parse', '/api/ai/agent']);
  });

  it('puts the daily brief in the chat and reuses it for the rest of the day', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ result: '## Today\n\nCall the DMV.' }) }));
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Daily brief/ }));
    expect(await screen.findByText('Today')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Daily brief/ }));
    await waitFor(() => expect(screen.getAllByText('Today')).toHaveLength(2));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('writes a task guide into the chat and saves it to the task', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ result: 'Step 1: find the registration.' }) })));
    render(<App />);
    fireEvent.click(screen.getAllByRole('button', { name: /Proactive Execute/ })[0]);
    const chat = screen.getByRole('region', { name: 'Tempo chat' });
    expect(await within(chat).findByText(/Step 1: find the registration/)).toBeInTheDocument();
    fireEvent.click(within(chat).getByRole('button', { name: 'Save draft to task' }));
    await waitFor(() => expect(stored()[0].draft).toContain('Step 1'));
    expect(within(chat).getByText('Saved to the task')).toBeInTheDocument();
  });
});
