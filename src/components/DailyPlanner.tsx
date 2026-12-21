import React from 'react';
import { Task } from '../types';
import { Clock, CalendarDays, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { useToast } from './ToastContext';
import { useLocalStorage } from '../hooks/useLocalStorage';

interface ScheduledBlock {
  timeFrame: string;
  taskId: string;
  taskTitle: string;
  advice: string;
}

interface DailyPlannerProps {
  tasks: Task[];
}

interface FixedCommitment {
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
}

interface SavedSchedule {
  date: string;
  commitmentKey: string;
  blocks: ScheduledBlock[];
}

function localDateValue(date = new Date()): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

export function DailyPlanner({ tasks }: DailyPlannerProps) {
  const { addToast } = useToast();
  const [savedSchedule, setSavedSchedule] = useLocalStorage<SavedSchedule | null>('tempo_schedule_v2', null);
  const [commitments, setCommitments] = useLocalStorage<FixedCommitment[]>('tempo_fixed_commitments', []);
  const [isGenerating, setIsGenerating] = React.useState(false);
  const [commitmentTitle, setCommitmentTitle] = React.useState('');
  const [commitmentDate, setCommitmentDate] = React.useState(localDateValue);
  const [commitmentStart, setCommitmentStart] = React.useState('20:30');
  const [commitmentEnd, setCommitmentEnd] = React.useState('21:30');
  const today = localDateValue();
  const todayCommitments = commitments.filter(commitment => commitment.date === today);
  const commitmentKey = todayCommitments
    .map(({ id, title, start, end }) => `${id}:${title}:${start}:${end}`)
    .sort()
    .join('|');
  const schedule = savedSchedule?.date === today && savedSchedule.commitmentKey === commitmentKey ? savedSchedule.blocks : [];

  const addCommitment = (event: React.FormEvent) => {
    event.preventDefault();
    const title = commitmentTitle.trim();
    if (!title || !commitmentDate || !commitmentStart || !commitmentEnd) return;
    if (commitmentStart >= commitmentEnd) {
      addToast('Commitment end time must be after its start time.', 'error');
      return;
    }
    const overlaps = commitments.some(commitment => commitment.date === commitmentDate && commitmentStart < commitment.end && commitmentEnd > commitment.start);
    if (overlaps) {
      addToast('That commitment overlaps another reserved time.', 'error');
      return;
    }
    setCommitments(previous => [...previous, { id: crypto.randomUUID(), title, date: commitmentDate, start: commitmentStart, end: commitmentEnd }]);
    setSavedSchedule(null);
    setCommitmentTitle('');
    addToast('Fixed commitment added. Regenerate the plan to schedule around it.', 'success');
  };

  const removeCommitment = (id: string) => {
    setCommitments(previous => previous.filter(commitment => commitment.id !== id));
    setSavedSchedule(null);
  };

  const generateSchedule = async () => {
    if (tasks.length === 0) return;
    setIsGenerating(true);
    try {
      const response = await fetch('/api/ai/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tasks,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          fixedCommitments: todayCommitments.map(({ id, title, start, end }) => ({ id, title, start, end })),
        }),
      });
      const data = await response.json();
      if (response.ok && data.result) {
        const expectedIds = todayCommitments.map(commitment => commitment.id).sort();
        const appliedIds = Array.isArray(data.appliedFixedCommitmentIds) ? [...data.appliedFixedCommitmentIds].sort() : [];
        if (expectedIds.length > 0 && JSON.stringify(appliedIds) !== JSON.stringify(expectedIds)) {
          throw new Error("The running Tempo server did not apply today's fixed commitments. Restart both Tempo services and regenerate.");
        }
        setSavedSchedule({ date: today, commitmentKey, blocks: data.result });
        if (Array.isArray(data.warnings) && data.warnings.length > 0) addToast(data.warnings[0], 'info');
      } else {
        throw new Error(data.error || 'Failed to generate schedule');
      }
    } catch (e: any) {
      console.error(e);
      addToast(`Schedule generation failed: ${e.message}`, 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const timeline = [
    ...schedule.map(block => ({ kind: 'task' as const, start: block.timeFrame.split('–')[0], block })),
    ...todayCommitments.map(commitment => ({ kind: 'commitment' as const, start: commitment.start, commitment })),
  ].sort((left, right) => left.start.localeCompare(right.start));

  return (
    <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm mt-8">
      {/* The planner lives in the narrow side column, so the button sits under the
          title at every screen width; side by side it wrapped or overflowed the card. */}
      <div className="flex flex-col gap-3 mb-6">
        <div className="flex min-w-0 items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
            <CalendarDays className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold tracking-tight text-gray-900">Deterministic Daily Planner</h2>
        </div>
        
        <button
          id="plan-day-btn"
          onClick={generateSchedule}
          disabled={isGenerating || tasks.length === 0}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 w-full justify-center"
        >
          {isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {schedule.length > 0 ? "Regenerate" : "Auto-plan day"}
        </button>
      </div>

      <details className="mb-6 min-w-0 rounded-2xl border border-gray-200 bg-gray-50/70 p-4">
        <summary className="cursor-pointer list-none font-semibold text-gray-900 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span>Fixed commitments</span>
          <span className="shrink-0 text-xs font-medium text-gray-500">Today: {todayCommitments.length}</span>
        </summary>
        <p className="text-sm text-gray-500 mt-2">Reserve classes, appointments, and other times that generated work must not overlap.</p>
        <form onSubmit={addCommitment} className="mt-5 space-y-4">
          <label className="block min-w-0 text-xs font-medium text-gray-700">
            Commitment
            <input aria-label="Commitment title" value={commitmentTitle} onChange={event => setCommitmentTitle(event.target.value)} placeholder="e.g. Evening class" className="mt-1.5 block h-11 w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-sm" required />
          </label>
          <label className="block min-w-0 text-xs font-medium text-gray-700">
            Date
            <input aria-label="Commitment date" type="date" value={commitmentDate} onChange={event => setCommitmentDate(event.target.value)} className="mt-1.5 block h-11 w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-sm" required />
          </label>
          <label className="block min-w-0 text-xs font-medium text-gray-700">
            Start time
            <input aria-label="Commitment start" type="time" value={commitmentStart} onChange={event => setCommitmentStart(event.target.value)} className="mt-1.5 block h-11 w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-sm" required />
          </label>
          <label className="block min-w-0 text-xs font-medium text-gray-700">
            End time
            <input aria-label="Commitment end" type="time" value={commitmentEnd} onChange={event => setCommitmentEnd(event.target.value)} className="mt-1.5 block h-11 w-full min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-sm" required />
          </label>
          <button type="submit" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-gray-800"><Plus className="w-4 h-4 shrink-0" />Add fixed commitment</button>
        </form>
        {commitments.length > 0 && (
          <ul className="mt-4 space-y-2">
            {[...commitments].sort((left, right) => `${left.date} ${left.start}`.localeCompare(`${right.date} ${right.start}`)).map(commitment => (
              <li key={commitment.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm">
                <span className="min-w-0"><strong className="block truncate text-gray-900">{commitment.title}</strong><span className="text-gray-500">{commitment.date} · {commitment.start}–{commitment.end}</span></span>
                <button type="button" onClick={() => removeCommitment(commitment.id)} aria-label={`Remove ${commitment.title}`} className="shrink-0 rounded-lg p-2 text-gray-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </details>

      {timeline.length > 0 ? (
          <div className="space-y-4 relative before:absolute before:inset-0 before:ml-[1.125rem] before:-translate-x-px before:h-full before:w-0.5 before:bg-gradient-to-b before:from-transparent before:via-gray-200 before:to-transparent">
          {timeline.map(item => item.kind === 'task' ? (
            <div key={`task-${item.block.taskId}`} className="relative flex items-start gap-4 group">
              <div className="flex items-center justify-center w-10 h-10 rounded-full border-4 border-white bg-indigo-100 text-indigo-600 shadow shrink-0 z-10"><Clock className="w-4 h-4" /></div>
              <div className="flex-1 bg-white p-4 rounded-2xl border border-gray-100 shadow-sm group-hover:border-indigo-200 transition-colors mt-1">
                <div className="text-xs font-bold text-indigo-600 uppercase tracking-wider mb-1">{item.block.timeFrame}</div>
                <div className="font-semibold text-gray-900 mb-1 leading-tight">{item.block.taskTitle}</div>
                <div className="text-sm text-gray-500">{item.block.advice}</div>
              </div>
            </div>
          ) : (
            <div key={`commitment-${item.commitment.id}`} className="relative flex items-start gap-4 group">
              <div className="flex items-center justify-center w-10 h-10 rounded-full border-4 border-white bg-amber-100 text-amber-700 shadow shrink-0 z-10"><CalendarDays className="w-4 h-4" /></div>
              <div className="flex-1 bg-amber-50 p-4 rounded-2xl border border-amber-200 shadow-sm mt-1">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">{item.commitment.start}–{item.commitment.end}</span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 bg-amber-100 rounded-full px-2 py-0.5">Reserved</span>
                </div>
                <div className="font-semibold text-gray-900 mb-1 leading-tight">{item.commitment.title}</div>
                <div className="text-sm text-amber-800/80">Fixed commitment - generated work will not overlap this time.</div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-center py-8 bg-gray-50 rounded-2xl border border-dashed border-gray-200">
          <p className="text-gray-500 text-sm mb-2">Build a feasible workday from urgency, deadlines, estimates, and breaks.</p>
        </div>
      )}
    </div>
  );
}
