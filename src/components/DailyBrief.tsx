import React, { useEffect, useRef, useState } from 'react';
import { Task } from '../types';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { RefreshCw, Sun, X, Loader2 } from 'lucide-react';
import Markdown from 'react-markdown';
import { formatDailyBrief } from '../dailyBrief';

interface DailyBriefProps { tasks: Task[] }
interface CachedBrief { date: string; content: string }

export function DailyBrief({ tasks }: DailyBriefProps) {
  const [cachedBrief, setCachedBrief] = useLocalStorage<CachedBrief | null>('tempo_daily_brief', null);
  const [brief, setBrief] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const generateBrief = async (force = false) => {
    const today = new Date().toISOString().split('T')[0];
    if (!force && cachedBrief?.date === today) {
      setBrief(cachedBrief.content);
      setIsOpen(true);
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setIsOpen(true);
    setIsLoading(true);
    try {
      const res = await fetch('/api/ai/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          task: "Prepare today's local task brief",
          action: `Summarize at-risk deadlines and list three precise next actions. Return readable Markdown only, never JSON. Tasks: ${JSON.stringify(tasks)}`,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.result) throw new Error(data.error || 'Daily brief generation failed');
      const content = formatDailyBrief(data.result);
      setBrief(content);
      setCachedBrief({ date: today, content });
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        console.error('Daily brief error', error);
        setBrief('The daily brief could not be generated. Your tasks remain available below.');
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setIsLoading(false);
      }
    }
  };

  const close = () => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setIsLoading(false);
    setIsOpen(false);
  };

  return (
    <>
      <div className="flex justify-end mb-6">
        <button
          type="button"
          onClick={() => generateBrief(false)}
          disabled={tasks.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-amber-50 text-amber-800 border border-amber-200 rounded-xl text-sm font-medium hover:bg-amber-100 disabled:opacity-50 disabled:cursor-not-allowed"
          title={tasks.length === 0 ? 'Add a task to generate a daily brief' : 'Generate a daily brief on demand'}
        >
          <Sun className="w-4 h-4" />
          {cachedBrief?.date === new Date().toISOString().split('T')[0] ? 'Open daily brief' : 'Generate daily brief'}
        </button>
      </div>

      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-gray-900/40 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="daily-brief-title">
          <div className="bg-white rounded-3xl p-6 md:p-8 max-w-2xl w-full shadow-2xl relative max-h-[90vh] flex flex-col">
            <button onClick={close} title="Close Daily Brief" aria-label="Close Daily Brief" className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition-colors">
              <X className="w-6 h-6" />
            </button>
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-amber-600"><Sun className="w-5 h-5" /></div>
              <h2 id="daily-brief-title" className="text-2xl font-bold text-gray-900">Your Daily Brief</h2>
            </div>

            <div className="overflow-y-auto pr-2 flex-1 min-h-0">
              {isLoading ? (
                <div className="flex flex-col items-center justify-center py-12 gap-3 text-gray-500">
                  <Loader2 className="w-8 h-8 animate-spin text-amber-500" />
                  <p className="text-sm font-medium">Assembling your day…</p>
                  <p className="text-xs text-gray-400">Local generation can take a minute on limited hardware.</p>
                </div>
              ) : (
                <div className="prose prose-sm md:prose-base prose-amber max-w-none markdown-body"><Markdown>{brief}</Markdown></div>
              )}
            </div>

            <div className="mt-6 pt-6 border-t border-gray-100 flex justify-end gap-3">
              {isLoading ? (
                <button onClick={close} className="px-5 py-2.5 border border-gray-200 text-gray-700 font-medium rounded-xl hover:bg-gray-50">Cancel</button>
              ) : (
                <>
                  <button onClick={() => generateBrief(true)} className="inline-flex items-center gap-2 px-5 py-2.5 border border-gray-200 text-gray-700 font-medium rounded-xl hover:bg-gray-50"><RefreshCw className="w-4 h-4" />Regenerate</button>
                  <button onClick={close} className="px-6 py-2.5 bg-amber-600 text-white font-medium rounded-xl hover:bg-amber-700">Let's do this</button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
