import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Subtask, Task } from '../types';
import { formatTaskDueDate } from '../taskDates';

export interface DraftTask {
  title: string;
  priority: Task['priority'];
  urgency: number;
  subtasks: (string | Subtask)[];
  deadline?: string;
  dueDate?: string;
}

interface TaskPreviewProps {
  drafts: DraftTask[];
  warnings: string[];
  onConfirm: (tasks: DraftTask[]) => void;
  onDiscard: () => void;
}

interface Row {
  include: boolean;
  title: string;
  priority: Task['priority'];
  dueInput: string;
  dueEdited: boolean;
}

const pad = (value: number) => String(value).padStart(2, '0');

function toLocalInput(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalInput(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

// Extracted tasks are shown here first. Nothing reaches the task list until the
// user confirms, so a wrong title, priority or date can be fixed or left out.
export function TaskPreview({ drafts, warnings, onConfirm, onDiscard }: TaskPreviewProps) {
  const [rows, setRows] = useState<Row[]>(() => drafts.map(draft => ({
    include: true,
    title: draft.title,
    priority: draft.priority,
    dueInput: toLocalInput(draft.dueDate),
    dueEdited: false,
  })));

  const update = (index: number, change: Partial<Row>) => setRows(prev => prev.map((row, i) => (i === index ? { ...row, ...change } : row)));
  const selected = rows.filter(row => row.include);
  const canConfirm = selected.length > 0 && selected.every(row => row.title.trim().length > 0);

  const confirm = () => {
    if (!canConfirm) return;
    onConfirm(drafts.flatMap((draft, index) => {
      const row = rows[index];
      if (!row.include) return [];
      const task: DraftTask = { ...draft, title: row.title.trim(), priority: row.priority };
      if (row.dueEdited) {
        const dueDate = fromLocalInput(row.dueInput);
        if (dueDate) {
          task.dueDate = dueDate;
          delete task.deadline;
        } else {
          delete task.dueDate;
        }
      }
      return [task];
    }));
  };

  return (
    <section aria-label="Review extracted tasks" className="bg-white p-6 rounded-3xl border border-indigo-200 shadow-sm">
      <h2 className="text-lg font-bold tracking-tight text-gray-900">Review before adding</h2>
      <p className="text-sm text-gray-500 mb-4">Nothing has been added yet. Fix or untick anything that is wrong.</p>

      {warnings.length > 0 && (
        <ul className="mb-4 space-y-1 rounded-2xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
          {warnings.map((warning, index) => (
            <li key={index} className="flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{warning}</li>
          ))}
        </ul>
      )}

      <ul className="space-y-3">
        {rows.map((row, index) => {
          const draft = drafts[index];
          const unresolved = !row.dueInput && Boolean(draft.deadline);
          const resolved = !row.dueEdited && draft.dueDate ? formatTaskDueDate(draft.dueDate) : undefined;
          return (
            <li key={index} className={`rounded-2xl border p-3 ${row.include ? 'border-gray-200' : 'border-gray-100 opacity-60'}`}>
              <div className="flex flex-wrap items-center gap-2">
                <input type="checkbox" checked={row.include} onChange={event => update(index, { include: event.target.checked })} aria-label={`Include task ${index + 1}`} className="w-4 h-4" />
                <input type="text" value={row.title} onChange={event => update(index, { title: event.target.value })} aria-label={`Title for task ${index + 1}`} className="flex-1 min-w-40 rounded-xl border border-gray-200 px-3 py-1.5 text-sm" />
                <select value={row.priority} onChange={event => update(index, { priority: event.target.value as Task['priority'] })} aria-label={`Priority for task ${index + 1}`} className="rounded-xl border border-gray-200 px-2 py-1.5 text-sm">
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
                <input type="datetime-local" value={row.dueInput} onChange={event => update(index, { dueInput: event.target.value, dueEdited: true })} aria-label={`Due date for task ${index + 1}`} className="rounded-xl border border-gray-200 px-2 py-1.5 text-sm" />
              </div>
              {resolved && <p className="mt-2 text-xs text-gray-500">Due {resolved}</p>}
              {unresolved && (
                <p className="mt-2 text-xs text-amber-700">
                  Deadline &quot;{draft.deadline}&quot; could not be turned into a date. Set one above or leave it empty.
                </p>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onDiscard} className="px-4 py-2 rounded-xl text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200">Discard</button>
        <button type="button" onClick={confirm} disabled={!canConfirm} className="px-4 py-2 rounded-xl text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed">
          Add {selected.length} {selected.length === 1 ? 'task' : 'tasks'}
        </button>
      </div>
    </section>
  );
}
