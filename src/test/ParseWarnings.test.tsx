import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../App';
import * as ToastContext from '../components/ToastContext';

const send = (text: string) => {
  fireEvent.change(screen.getByLabelText('Message Tempo'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: /Send/ }));
};

describe('Extraction warning delivery in the chat', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal('Notification', { permission: 'denied' });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps every extraction warning in one notification and stores nothing before confirmation', async () => {
    const addToast = vi.fn();
    vi.spyOn(ToastContext, 'useToast').mockReturnValue({ addToast });
    const warnings = ['First deadline was unresolved.', 'Second deadline was already past.'];
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ result: [{ title: 'Synthetic task', priority: 'Medium', urgency: 5, subtasks: [] }], warnings }),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    send('Synthetic task by Friday');
    await waitFor(() => expect(addToast).toHaveBeenCalledWith(warnings.join('\n'), 'info'));
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/ai/parse')).toHaveLength(1);
    expect(JSON.parse(window.localStorage.getItem('tempo_tasks') || '[]')).toHaveLength(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 task' }));
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem('tempo_tasks') || '[]')).toHaveLength(1));
    expect(await screen.findByText('Added 1 task to the board.')).toBeInTheDocument();
  });

  it('discarding the review stores nothing and leaves a note in the chat', async () => {
    vi.spyOn(ToastContext, 'useToast').mockReturnValue({ addToast: vi.fn() });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ result: [{ title: 'Synthetic task', priority: 'Medium', urgency: 5, subtasks: [] }], warnings: [] }),
    }));
    render(<App />);
    send('Synthetic task');
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('Discarded; nothing was added.')).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem('tempo_tasks') || '[]')).toHaveLength(0);
  });

  it('does not show malformed warnings as objects or empty notifications', async () => {
    const addToast = vi.fn();
    vi.spyOn(ToastContext, 'useToast').mockReturnValue({ addToast });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ result: [], warnings: [null, {}, '  ', 'A real warning.'] }),
    }));
    render(<App />);
    send('Synthetic task');
    await waitFor(() => expect(addToast).toHaveBeenCalledWith('A real warning.', 'info'));
    expect(addToast.mock.calls.filter(([message]) => message.includes('warning'))).toHaveLength(1);
  });
});
