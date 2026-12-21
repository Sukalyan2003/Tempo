import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { TaskPreview, DraftTask } from '../components/TaskPreview';

const drafts: DraftTask[] = [
  { title: 'Pay electricity bill', priority: 'High', urgency: 8, subtasks: [], dueDate: '2026-11-20T12:00:00.000Z' },
  { title: 'Review the architecture', priority: 'Medium', urgency: 5, subtasks: [], deadline: 'in two weeks' },
];

describe('TaskPreview', () => {
  it('adds only the ticked tasks, with edits, and leaves untouched dates exactly as extracted', () => {
    const onConfirm = vi.fn();
    render(<TaskPreview drafts={drafts} warnings={['Could not safely resolve \'in two weeks\'.']} onConfirm={onConfirm} onDiscard={vi.fn()} />);

    expect(screen.getByText(/Could not safely resolve/)).toBeInTheDocument();
    expect(screen.getByText(/Deadline "in two weeks" could not be turned into a date/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Title for task 1'), { target: { value: '  Pay the electricity bill ' } });
    fireEvent.change(screen.getByLabelText('Priority for task 1'), { target: { value: 'Low' } });
    fireEvent.click(screen.getByLabelText('Include task 2'));
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 task' }));

    expect(onConfirm).toHaveBeenCalledWith([
      { title: 'Pay the electricity bill', priority: 'Low', urgency: 8, subtasks: [], dueDate: '2026-11-20T12:00:00.000Z' },
    ]);
  });

  it('replaces unresolved deadline wording when the user sets a date, and can clear a date', () => {
    const onConfirm = vi.fn();
    render(<TaskPreview drafts={drafts} warnings={[]} onConfirm={onConfirm} onDiscard={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Due date for task 1'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Due date for task 2'), { target: { value: '2026-11-28T09:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 tasks' }));

    const [first, second] = onConfirm.mock.calls[0][0];
    expect(first).not.toHaveProperty('dueDate');
    expect(second.dueDate).toBe(new Date('2026-11-28T09:30').toISOString());
    expect(second).not.toHaveProperty('deadline');
  });

  it('cannot add nothing or an empty title, and discard adds nothing', () => {
    const onConfirm = vi.fn();
    const onDiscard = vi.fn();
    render(<TaskPreview drafts={[drafts[0]]} warnings={[]} onConfirm={onConfirm} onDiscard={onDiscard} />);

    fireEvent.change(screen.getByLabelText('Title for task 1'), { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Add 1 task' })).toBeDisabled();
    fireEvent.click(screen.getByLabelText('Include task 1'));
    expect(screen.getByRole('button', { name: 'Add 0 tasks' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));

    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
