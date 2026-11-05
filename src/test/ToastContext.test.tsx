import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ToastProvider, useToast } from '../components/ToastContext';

function Notifications() {
  const { addToast } = useToast();
  return <button onClick={() => {
    addToast('First warning.\nAnother detail.', 'info');
    addToast('Second notification.', 'success');
  }}>Add notifications</button>;
}

describe('Independent notification identity', () => {
  afterEach(() => vi.restoreAllMocks());

  it('closing one notification never removes another created in the same millisecond', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234);
    render(<ToastProvider><Notifications /></ToastProvider>);
    fireEvent.click(screen.getByText('Add notifications'));
    expect(screen.getAllByRole('button', { name: 'Close toast' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Close toast' })[0]);
    expect(screen.queryByText(/First warning/)).not.toBeInTheDocument();
    expect(screen.getByText('Second notification.')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Close toast' })).toHaveLength(1);
  });
});
