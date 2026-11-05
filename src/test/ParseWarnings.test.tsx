import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../App';
import * as ToastContext from '../components/ToastContext';

vi.mock('../components/BrainDump', () => ({
  BrainDump: ({ onSubmit, onImageSubmit }: {
    onSubmit: (text: string) => Promise<void>;
    onImageSubmit: (data: string, mime: string) => Promise<void>;
  }) => <>
    <button onClick={() => void onSubmit('Synthetic task')}>Import text fixture</button>
    <button onClick={() => void onImageSubmit('fixture', 'image/png')}>Import image fixture</button>
  </>,
}));

describe('Extraction warning delivery', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal('Notification', { permission: 'denied' });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(['text', 'image'])('keeps every %s extraction warning in one notification', async mode => {
    const addToast = vi.fn();
    vi.spyOn(ToastContext, 'useToast').mockReturnValue({ addToast });
    const warnings = ['First deadline was unresolved.', 'Second deadline was already past.'];
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ result: [{ title: 'Synthetic task', priority: 'Medium', urgency: 5, subtasks: [] }], warnings }),
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);
    fireEvent.click(screen.getByText(`Import ${mode} fixture`));
    await waitFor(() => expect(addToast).toHaveBeenCalledWith(warnings.join('\n'), 'info'));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(mode === 'text' ? '/api/ai/parse' : '/api/ai/parse-image');
    expect(JSON.parse(window.localStorage.getItem('tempo_tasks') || '[]')).toHaveLength(1);
    expect(addToast.mock.calls.filter(([message]) => message.includes('deadline'))).toHaveLength(1);
  });

  it('does not show malformed warnings as objects or empty notifications', async () => {
    const addToast = vi.fn();
    vi.spyOn(ToastContext, 'useToast').mockReturnValue({ addToast });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ result: [], warnings: [null, {}, '  ', 'A real warning.'] }),
    }));
    render(<App />);
    fireEvent.click(screen.getByText('Import text fixture'));
    await waitFor(() => expect(addToast).toHaveBeenCalledWith('A real warning.', 'info'));
    expect(addToast).toHaveBeenCalledTimes(1);
  });
});
