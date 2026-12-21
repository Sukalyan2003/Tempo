import React, { useState, useEffect } from 'react';
import { Task, Subtask, AiStatus } from './types';
import { TaskCard } from './components/TaskCard';
import { HabitTracker } from './components/HabitTracker';
import { DailyPlanner } from './components/DailyPlanner';
import { FocusMode } from './components/FocusMode';
import { Target, CheckCircle2, BarChart3, AlertTriangle, LayoutGrid, List, Clock, X, Cpu } from 'lucide-react';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useToast } from './components/ToastContext';
import { applyAgentActions } from './agentReducer';
import { formatGeneratedContent, readableTimestamps } from './generatedContent';
import { formatTaskDueDate } from './taskDates';

import { CapabilityPanel } from './components/CapabilityPanel';
import { DraftTask } from './components/TaskPreview';
import { TempoChat, ChatMessage } from './components/TempoChat';
import { routeMessage, ChatRoute } from './chatRouting';
import { formatDailyBrief } from './dailyBrief';

const CHAT_LIMIT = 60;
const newId = () => crypto.randomUUID();

// One line per proposed change, naming the tasks it touches.
function describeAction(action: any, tasks: Task[]): string {
  const title = (id: string) => tasks.find(task => task.id === id)?.title || 'a task';
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'no date');
  switch (action.name) {
    case 'createTask': return `Create "${action.args.title}"${action.args.dueDate ? ` due ${when(action.args.dueDate)}` : ''}`;
    case 'rescheduleTask': return `Move "${title(action.args.taskId)}" to ${when(action.args.newDueDate)}`;
    case 'rescheduleTasks': return `Move ${action.args.taskIds.map((id: string) => `"${title(id)}"`).join(', ')} to ${when(action.args.newDueDate)}`;
    case 'setPriority': return `Set "${title(action.args.taskId)}" to ${action.args.priority} priority`;
    case 'completeTask': return `Mark "${title(action.args.taskId)}" as done`;
    default: return action.name;
  }
}
import { BackupControls } from './components/BackupControls';

export default function App() {
  const { addToast } = useToast();
  const [tasks, setTasks] = useLocalStorage<Task[]>('tempo_tasks', []);
  const [completedTasks, setCompletedTasks] = useLocalStorage<Task[]>('tempo_done', []);
  const [isMatrixView, setIsMatrixView] = useState(false);
  const [focusTaskId, setFocusTaskId] = useState<string | null>(null);
  const focusTask = tasks.find(t => t.id === focusTaskId) ?? null;
  const [chat, setChat] = useLocalStorage<ChatMessage[]>('tempo_chat', []);
  const [chatBusy, setChatBusy] = useState(false);
  const [cachedBrief, setCachedBrief] = useLocalStorage<{ date: string; content: string } | null>('tempo_daily_brief', null);
  const [escalationReasons, setEscalationReasons] = useLocalStorage<Record<string, string>>('tempo_escalations', {});
  const [sprintCount] = useLocalStorage('tempo_sprints', 0);
  const [habits] = useLocalStorage<any[]>('tempo_habits', []);
  const [agentLogs, setAgentLogs] = useLocalStorage<{timestamp: string, note: string}[]>('tempo_agent_logs', []);
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [showCapabilities, setShowCapabilities] = useState(false);
  // A reload must not leave a "thinking" bubble behind.
  useEffect(() => { setChat(prev => prev.filter(message => !(message.role === 'tempo' && message.kind === 'thinking'))); }, []);
  const activeHabitsCount = habits.filter(h => h.streak > 0).length;

  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(console.error);
    }
  }, []);

  const refreshAiStatus = () => {
    fetch('/api/ai/status').then(async response => {
      if (!response.ok) throw new Error('Status unavailable');
      setAiStatus(await response.json());
    }).catch(() => setAiStatus({ state: 'unavailable', provider: 'ollama', model: 'unknown', visionModel: 'unknown', ollama: false, text: false, vision: false, tools: false, queue: { running: false, pending: 0 }, promptVersion: 'unknown', detail: 'The local Tempo server is unavailable.' }));
  };

  useEffect(() => {
    if (import.meta.env.MODE === 'test') return;
    refreshAiStatus();
  }, []);

  useEffect(() => {
    let changed = false;
    const now = new Date();
    
    // Prune stale reasons and clone
    const existingTaskIds = new Set(tasks.map(t => t.id));
    const newReasons = Object.keys(escalationReasons).reduce((acc, key) => {
      if (existingTaskIds.has(key)) acc[key] = escalationReasons[key];
      else changed = true;
      return acc;
    }, {} as Record<string, string>);
    
    const updatedTasks = tasks.map(t => {
      if (!t.dueDate) return t;
      if (t.dismissed || (t.snoozedUntil && new Date(t.snoozedUntil).getTime() > now.getTime())) {
        if (newReasons[t.id]) {
          delete newReasons[t.id];
          changed = true;
        }
        return t;
      }
      
      const due = new Date(t.dueDate);
      const hoursLeft = (due.getTime() - now.getTime()) / (1000 * 60 * 60);
      
      const isPastDue = hoursLeft < 0;
      const overdueMsg = `Overdue by ${Math.floor(Math.abs(hoursLeft))} hours. Urgency maximized.`;
      
      if (isPastDue && (t.urgency < 10 || newReasons[t.id] !== overdueMsg)) {
        changed = true;
        if (newReasons[t.id] !== overdueMsg) {
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification('Task Overdue', { body: `${t.title} is overdue!` });
          }
        }
        newReasons[t.id] = overdueMsg;
        return { ...t, urgency: 10, priority: 'High' as const };
      }
      
      const soonMsg = `Due ${formatTaskDueDate(t.dueDate, now) || 'within 24h'}. Urgency escalated.`;
      if (hoursLeft >= 0 && hoursLeft <= 24 && (t.urgency < 8 || newReasons[t.id] !== soonMsg)) {
        changed = true;
        if (newReasons[t.id] !== soonMsg) {
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification('Task Due Soon', { body: `${t.title} is due within 24 hours.` });
          }
        }
        newReasons[t.id] = soonMsg;
        return { ...t, urgency: Math.max(8, t.urgency + 3), priority: 'High' as const };
      }
      return t;
    });

    if (changed) {
      setTasks(updatedTasks);
      setEscalationReasons(newReasons);
    }
  }, [tasks, setTasks, escalationReasons, setEscalationReasons]);

  const atRiskTasks = tasks.filter(t => {
    if (t.dismissed) return false;
    if (t.snoozedUntil && new Date(t.snoozedUntil).getTime() > new Date().getTime()) return false;
    if (!t.dueDate) return false;
    const hoursLeft = (new Date(t.dueDate).getTime() - new Date().getTime()) / (1000 * 60 * 60);
    return hoursLeft <= 24;
  }).sort((a, b) => new Date(a.dueDate!).getTime() - new Date(b.dueDate!).getTime());

  const lingeringTasks = tasks.filter(t => {
    if (t.dismissed) return false;
    if (t.dueDate) return false;
    if (t.urgency >= 7 || t.priority === 'High') return false;
    if (!t.lastTouched) return false;
    // For test capability we might need a shorter span if needed, but 7 days is good
    const daysSinceTouch = (new Date().getTime() - new Date(t.lastTouched).getTime()) / (1000 * 60 * 60 * 24);
    return daysSinceTouch >= 7;
  }).sort((a, b) => new Date(a.lastTouched!).getTime() - new Date(b.lastTouched!).getTime()).slice(0, 3);

  const handleSnooze = (taskId: string, hours: number) => {
    const until = new Date(new Date().getTime() + hours * 60 * 60 * 1000).toISOString();
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, snoozedUntil: until } : t));
  };

  const handleDismiss = (taskId: string) => {
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, dismissed: true } : t));
  };

  const handleTouch = (taskId: string) => {
    setTasks(prev => prev.map(t => t.id === taskId ? { ...t, lastTouched: new Date().toISOString() } : t));
  };

  const addAgentLog = (note: string) => {
    setAgentLogs(prev => {
      const next = [{ timestamp: new Date().toISOString(), note }, ...prev];
      return next.slice(0, 50); // Keep last 50 logs
    });
  };

  const handleAgentActions = async (actions: any[]) => {
    const { newTasks, completedTaskIds } = applyAgentActions(tasks, actions);
    
    let finalTasks = [...newTasks];
    const newlyCompleted = finalTasks.filter(t => completedTaskIds.includes(t.id));
    
    if (newlyCompleted.length > 0) {
      setCompletedTasks(prev => {
        const next = [...prev, ...newlyCompleted.map(t => ({ ...t, completedAt: new Date().toISOString().split('T')[0] }))];
        if (next.length > 50) return next.slice(next.length - 50);
        return next;
      });
      finalTasks = finalTasks.filter(t => !completedTaskIds.includes(t.id));
    }
    
    setTasks(finalTasks);
    
    const counts = { created: 0, rescheduled: 0, setPriority: 0, completed: 0 };
    actions.forEach(a => {
      if (a.name === 'createTask') counts.created++;
      else if (a.name === 'rescheduleTask') counts.rescheduled++;
      else if (a.name === 'rescheduleTasks') counts.rescheduled += a.args.taskIds.length;
      else if (a.name === 'setPriority') counts.setPriority++;
      else if (a.name === 'completeTask') counts.completed++;
    });
    
    const msg = [];
    if (counts.created) msg.push(`created ${counts.created}`);
    if (counts.rescheduled) msg.push(`rescheduled ${counts.rescheduled}`);
    if (counts.setPriority) msg.push(`prioritized ${counts.setPriority}`);
    if (counts.completed) msg.push(`completed ${counts.completed}`);
    
    if (msg.length > 0) {
      addToast(`Done: ${msg.join(', ')}`, 'success');
      actions.forEach(a => addAgentLog(`Agent applied: ${a.name}`));
    }
  };

  const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
  const pushChat = (...messages: ChatMessage[]) => setChat(prev => [...prev, ...messages].slice(-CHAT_LIMIT));
  const replaceChat = (id: string, message: ChatMessage | null) =>
    setChat(prev => message ? prev.map(item => item.id === id ? message : item) : prev.filter(item => item.id !== id));
  const patchChat = (id: string, change: Partial<ChatMessage>) =>
    setChat(prev => prev.map(item => item.id === id ? { ...item, ...change } as ChatMessage : item));
  const cleanWarnings = (value: unknown) => Array.isArray(value)
    ? value.filter((warning: unknown): warning is string => typeof warning === 'string' && warning.trim().length > 0)
    : [];

  // Runs one request with a "thinking" bubble that the result replaces.
  const withThinking = async (label: string, work: () => Promise<ChatMessage | ChatMessage[] | null>) => {
    const thinking = newId();
    setChatBusy(true);
    pushChat({ id: thinking, role: 'tempo', kind: 'thinking', label });
    try {
      const result = await work();
      const list = result === null ? [] : Array.isArray(result) ? result : [result];
      setChat(prev => {
        const index = prev.findIndex(item => item.id === thinking);
        const next = [...prev];
        next.splice(index < 0 ? next.length : index, index < 0 ? 0 : 1, ...list);
        return next.slice(-CHAT_LIMIT);
      });
    } catch (error: any) {
      replaceChat(thinking, { id: thinking, role: 'tempo', kind: 'error', text: error?.message || 'Something went wrong.' });
    } finally {
      setChatBusy(false);
    }
  };

  const extractTasks = (text: string) => withThinking('Reading your note…', async () => {
    const response = await fetch('/api/ai/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: text, timezone: timezone() }),
    });
    const data = await response.json();
    if (!response.ok || !data.result) throw new Error(data.error || 'Failed to parse tasks');
    const warnings = cleanWarnings(data.warnings);
    if (warnings.length > 0) addToast(warnings.join('\n'), 'info');
    const drafts = Array.isArray(data.result) ? data.result as DraftTask[] : [];
    if (drafts.length === 0) return { id: newId(), role: 'tempo', kind: 'info', text: 'No tasks were found in that. If it was a question, use "ask instead".' };
    return { id: newId(), role: 'tempo', kind: 'tasks', drafts, warnings, status: 'pending' };
  });

  const askAgent = (text: string) => withThinking('Thinking…', async () => {
    const response = await fetch('/api/ai/agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: text,
        timezone: timezone(),
        tasks: tasks.map(t => ({ id: t.id, title: t.title, priority: t.priority, dueDate: t.dueDate, urgency: t.urgency })),
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Tempo could not answer.');
    const calls: any[] = data.calls || [];
    const changes = calls.filter(call => ['createTask', 'rescheduleTask', 'rescheduleTasks', 'setPriority', 'completeTask'].includes(call.name));
    const answer = calls.find(call => call.name === 'answer')?.args?.message;
    const out: ChatMessage[] = [];
    if (answer) out.push({ id: newId(), role: 'tempo', kind: 'answer', text: readableTimestamps(formatGeneratedContent(answer)) });
    if (calls.some(call => call.name === 'planDay')) {
      document.querySelector<HTMLButtonElement>('#plan-day-btn')?.click();
      out.push({ id: newId(), role: 'tempo', kind: 'info', text: 'Building today\'s plan in the planner on the right.' });
    }
    if (changes.length > 0) out.push({ id: newId(), role: 'tempo', kind: 'proposal', actions: changes, summaries: changes.map(change => describeAction(change, tasks)), status: 'pending' });
    if (out.length === 0) out.push({ id: newId(), role: 'tempo', kind: 'info', text: 'I have nothing to add to that.' });
    return out;
  });

  const runRoute = (text: string, route: ChatRoute) => (route === 'tasks' ? extractTasks(text) : askAgent(text));

  const handleSend = (text: string) => {
    const route = routeMessage(text, tasks.map(task => task.title));
    pushChat({ id: newId(), role: 'user', text, route });
    void runRoute(text, route);
  };

  const handleReroute = (messageId: string) => {
    const original = chat.find(message => message.id === messageId);
    if (!original || original.role !== 'user' || !original.route) return;
    const route: ChatRoute = original.route === 'tasks' ? 'agent' : 'tasks';
    pushChat({ id: newId(), role: 'user', text: original.text, route });
    void runRoute(original.text, route);
  };

  const handleImage = (base64: string, mimeType: string) => {
    pushChat({ id: newId(), role: 'user', text: '', image: true });
    void withThinking('Reading the image…', async () => {
      const response = await fetch('/api/ai/parse-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: { data: base64, mimeType }, timezone: timezone() }),
      });
      const data = await response.json();
      if (!response.ok || !data.result) throw new Error(data.error || 'Failed to parse image');
      const warnings = cleanWarnings(data.warnings);
      if (warnings.length > 0) addToast(warnings.join('\n'), 'info');
      const drafts = Array.isArray(data.result) ? data.result as DraftTask[] : [];
      if (drafts.length === 0) return { id: newId(), role: 'tempo', kind: 'info', text: 'No tasks were found in that image.' };
      return { id: newId(), role: 'tempo', kind: 'tasks', drafts, warnings, status: 'pending' };
    });
  };

  const handleConfirmTasks = (messageId: string, selected: DraftTask[]) => {
    const now = new Date().toISOString();
    setTasks(prev => [...prev, ...selected.map(t => ({ ...t, id: crypto.randomUUID(), createdAt: now, lastTouched: now }))]);
    patchChat(messageId, { status: 'added', added: selected.length } as Partial<ChatMessage>);
    addToast(`Added ${selected.length} ${selected.length === 1 ? 'task' : 'tasks'}`, 'success');
  };

  const handleApprove = (messageId: string) => {
    const proposal = chat.find(message => message.id === messageId);
    if (!proposal || proposal.role !== 'tempo' || proposal.kind !== 'proposal') return;
    void handleAgentActions(proposal.actions);
    patchChat(messageId, { status: 'approved' } as Partial<ChatMessage>);
  };

  const handleBrief = (force = false) => {
    const today = new Date().toISOString().split('T')[0];
    pushChat({ id: newId(), role: 'user', text: 'Daily brief' });
    if (!force && cachedBrief?.date === today) {
      pushChat({ id: newId(), role: 'tempo', kind: 'brief', text: cachedBrief.content });
      return;
    }
    void withThinking('Assembling your day…', async () => {
      const response = await fetch('/api/ai/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: "Prepare today's local task brief",
          action: `Summarize at-risk deadlines and list three precise next actions. Return readable Markdown only, never JSON. Tasks: ${JSON.stringify(tasks)}`,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.result) throw new Error(data.error || 'The daily brief could not be generated.');
      const content = readableTimestamps(formatDailyBrief(data.result));
      setCachedBrief({ date: today, content });
      return { id: newId(), role: 'tempo', kind: 'brief', text: content };
    });
  };

  const scrollToChat = () => document.querySelector('[aria-label="Tempo chat"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // A task's guide is written into the chat, where it can be saved to the task.
  const handleExecute = (task: Task) => {
    scrollToChat();
    pushChat({ id: newId(), role: 'user', text: `Help me get started on "${task.title}"` });
    if (task.draft) {
      pushChat({ id: newId(), role: 'tempo', kind: 'draft', taskId: task.id, title: task.title, text: formatGeneratedContent(task.draft, { hideTaskMetadata: true }), saved: true });
      return;
    }
    void withThinking(`Drafting a guide for "${task.title}"…`, async () => {
      const response = await fetch('/api/ai/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: task.title,
          action: `Draft a solution, outline, or quick start guide based on the subtasks: ${(task.subtasks || []).map((s: string | Subtask) => typeof s === 'string' ? s : s.title).join(', ')}`,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.result) throw new Error(data.error || 'The guide could not be written.');
      return { id: newId(), role: 'tempo', kind: 'draft', taskId: task.id, title: task.title, text: readableTimestamps(formatGeneratedContent(data.result, { hideTaskMetadata: true })), saved: false };
    });
  };

  const handleComplete = (taskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (task) {
      setCompletedTasks(prev => {
        const next = [...prev, { ...task, completedAt: new Date().toISOString().split('T')[0] }];
        if (next.length > 50) return next.slice(next.length - 50);
        return next;
      });
      setTasks(prev => prev.filter(t => t.id !== taskId));
    }
  };

  const handleUpdateTask = (updatedTask: Task) => {
    setTasks(prev => prev.map(t => t.id === updatedTask.id ? { ...updatedTask, lastTouched: new Date().toISOString() } : t));
  };

  const handleUpdateSubtask = (taskId: string, subtaskIdx: number, completed: boolean) => {
    setTasks(prev => prev.map(t => {
      if (t.id !== taskId) return t;
      const newSubtasks = [...(t.subtasks || [])];
      const sub = newSubtasks[subtaskIdx];
      if (sub) {
        newSubtasks[subtaskIdx] = typeof sub === 'string' ? { title: sub, completed } : { ...sub, completed };
      }
      return { ...t, subtasks: newSubtasks, lastTouched: new Date().toISOString() };
    }));
  };

  const handleSaveDraft = (messageId: string) => {
    const message = chat.find(item => item.id === messageId);
    if (!message || message.role !== 'tempo' || message.kind !== 'draft') return;
    setTasks(prev => prev.map(t => t.id === message.taskId ? { ...t, draft: message.text, lastTouched: new Date().toISOString() } : t));
    patchChat(messageId, { saved: true } as Partial<ChatMessage>);
    addToast('Draft saved to task', 'success');
  };

  const loadSampleTasks = () => {
    const now = new Date();
    setTasks([
      {
        id: crypto.randomUUID(),
        title: 'Finalize Hackathon Submission',
        priority: 'High',
        urgency: 10,
        createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString(),
        lastTouched: new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString(),
        dueDate: new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString(), // 2 hours from now
        subtasks: [
          { title: 'Record video demo', estimatedMinutes: 30, completed: false },
          { title: 'Write README.md', estimatedMinutes: 20, completed: true },
          { title: 'Submit on Devpost', estimatedMinutes: 10, completed: false }
        ]
      },
      {
        id: crypto.randomUUID(),
        title: 'Call the DMV',
        priority: 'Medium',
        urgency: 5,
        createdAt: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
        lastTouched: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(),
        dueDate: new Date(now.getTime() + 48 * 60 * 60 * 1000).toISOString(), // 2 days from now
        subtasks: [
          { title: 'Find vehicle registration', estimatedMinutes: 5, completed: false },
          { title: 'Wait on hold', estimatedMinutes: 45, completed: false }
        ]
      },
      {
        id: crypto.randomUUID(),
        title: 'Cancel gym membership',
        priority: 'Medium',
        urgency: 8,
        createdAt: new Date(now.getTime() - 72 * 60 * 60 * 1000).toISOString(),
        lastTouched: new Date(now.getTime() - 72 * 60 * 60 * 1000).toISOString(),
        dueDate: new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(), // 1 day ago (Overdue)
        subtasks: [
          { title: 'Find contract terms', estimatedMinutes: 10, completed: false },
          { title: 'Draft email request', estimatedMinutes: 15, completed: false }
        ]
      },
      {
        id: crypto.randomUUID(),
        title: 'Organize desk drawer',
        priority: 'Low',
        urgency: 2,
        createdAt: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString(), // 14 days ago (Lingering)
        lastTouched: new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString(),
        subtasks: [
          { title: 'Empty out all items', estimatedMinutes: 5, completed: false },
          { title: 'Sort into keep/throw', estimatedMinutes: 15, completed: false }
        ]
      }
    ]);
  };

  const sortedTasks = [...tasks].sort((a, b) => b.urgency - a.urgency);
  const urgentTasks = sortedTasks.filter(t => t.urgency >= 7 || t.priority === 'High');
  const normalTasks = sortedTasks.filter(t => t.urgency < 7 && t.priority !== 'High');

  const todayStr = new Date().toISOString().split('T')[0];
  const todayCompleted = completedTasks.filter(t => t.completedAt === todayStr);
  const totalRelevant = tasks.length + todayCompleted.length;
  const productivityScore = totalRelevant === 0 ? 100 : Math.round((todayCompleted.length / totalRelevant) * 100);

  // Matrix categories
  const q1 = tasks.filter(t => (t.urgency >= 7 || (t.dueDate && (new Date(t.dueDate).getTime() - new Date().getTime())/(1000*60*60) < 48)) && (t.priority === 'High' || t.priority === 'Medium'));
  const q2 = tasks.filter(t => !(t.urgency >= 7 || (t.dueDate && (new Date(t.dueDate).getTime() - new Date().getTime())/(1000*60*60) < 48)) && (t.priority === 'High' || t.priority === 'Medium'));
  const q3 = tasks.filter(t => (t.urgency >= 7 || (t.dueDate && (new Date(t.dueDate).getTime() - new Date().getTime())/(1000*60*60) < 48)) && t.priority === 'Low');
  const q4 = tasks.filter(t => !(t.urgency >= 7 || (t.dueDate && (new Date(t.dueDate).getTime() - new Date().getTime())/(1000*60*60) < 48)) && t.priority === 'Low');

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans selection:bg-indigo-100 selection:text-indigo-900 pb-24">
      <header className="px-6 py-6 md:py-8 max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-200">
              <Target className="w-6 h-6" />
            </div>
            <h1 className="text-3xl font-bold tracking-tight text-gray-900">Tempo</h1>
          </div>
          <p className="text-gray-500 font-medium">Your proactive priority assistant.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:justify-end">
        <button onClick={() => { setShowCapabilities(true); refreshAiStatus(); }} className="flex items-center gap-2 px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50 shadow-sm">
          <span className={`w-2 h-2 rounded-full ${aiStatus?.text ? 'bg-emerald-500' : aiStatus ? 'bg-red-500' : 'bg-amber-400'}`} />
          <Cpu className="w-4 h-4" />
          {aiStatus?.text ? aiStatus.model : 'Local capabilities'}
        </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6 items-start">
        <div className="min-w-0 space-y-6">
          <section className="space-y-6">
            <TempoChat
              messages={chat}
              busy={chatBusy}
              hasTasks={tasks.length > 0}
              visionAvailable={Boolean(aiStatus?.vision)}
              onSend={handleSend}
              onReroute={handleReroute}
              onImage={handleImage}
              onConfirmTasks={handleConfirmTasks}
              onDiscardTasks={id => patchChat(id, { status: 'discarded' } as Partial<ChatMessage>)}
              onApprove={handleApprove}
              onReject={id => patchChat(id, { status: 'rejected' } as Partial<ChatMessage>)}
              onSaveDraft={handleSaveDraft}
              onBrief={() => handleBrief(false)}
              onPlanDay={() => {
                document.querySelector<HTMLButtonElement>('#plan-day-btn')?.click();
                pushChat({ id: newId(), role: 'user', text: 'Plan my day' }, { id: newId(), role: 'tempo', kind: 'info', text: 'Built today\'s plan in the planner on the right. It is plain arithmetic, not the model.' });
              }}
              onClear={() => setChat([])}
            />
          </section>

          {atRiskTasks.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-3xl p-6 shadow-sm">
              <div className="flex items-center gap-2 mb-4">
                <AlertTriangle className="w-6 h-6 text-red-600" />
                <h2 className="text-xl font-bold tracking-tight text-red-900">Needs Attention Now</h2>
              </div>
              <div className="space-y-3">
                {atRiskTasks.map(t => {
                  const isOverdue = new Date(t.dueDate!).getTime() < new Date().getTime();
                  return (
                    <div key={t.id} className="flex flex-col sm:flex-row sm:items-center justify-between bg-white rounded-2xl p-4 border border-red-100 shadow-sm gap-4">
                      <div>
                        <div className="font-semibold text-gray-900 flex flex-wrap items-center gap-2 text-lg">
                          {t.title}
                          {isOverdue && <span className="bg-red-100 text-red-700 text-xs font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider">Overdue</span>}
                        </div>
                        <div className="text-sm text-red-600 font-medium mt-1">
                          {escalationReasons[t.id] || "Due soon"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button onClick={() => setFocusTaskId(t.id)} className="px-4 py-2 bg-red-600 text-white font-medium rounded-xl hover:bg-red-700 transition flex items-center justify-center shrink-0 shadow-sm text-sm">Focus</button>
                        <button onClick={() => handleSnooze(t.id, 1)} className="px-3 py-2 bg-red-50 text-red-700 font-medium rounded-xl hover:bg-red-100 transition border border-red-200 text-sm">Snooze 1h</button>
                        <button onClick={() => handleDismiss(t.id)} className="px-3 py-2 text-gray-400 hover:text-gray-600 transition" title="Dismiss"><X className="w-5 h-5" /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {lingeringTasks.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-3xl p-6 shadow-sm">
              <div className="flex items-center gap-2 mb-4">
                <Clock className="w-6 h-6 text-amber-600" />
                <h2 className="text-xl font-bold tracking-tight text-amber-900">Lingering</h2>
              </div>
              <p className="text-amber-800 text-sm mb-4">This has been sitting a while - still relevant?</p>
              <div className="space-y-3">
                {lingeringTasks.map(t => (
                  <div key={t.id} className="flex flex-col sm:flex-row sm:items-center justify-between bg-white rounded-2xl p-4 border border-amber-100 shadow-sm gap-4">
                    <div className="font-semibold text-gray-900">{t.title}</div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => { handleTouch(t.id); setFocusTaskId(t.id); }} className="px-4 py-2 bg-amber-100 text-amber-800 font-medium rounded-xl hover:bg-amber-200 transition text-sm">Review Now</button>
                      <button onClick={() => handleDismiss(t.id)} className="px-3 py-2 text-gray-400 hover:text-gray-600 transition" title="Dismiss"><X className="w-5 h-5" /></button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tasks.length > 0 && (
            <div className="flex justify-end mb-4">
              <div className="bg-white p-1 rounded-lg border border-gray-200 shadow-sm inline-flex">
                <button onClick={() => setIsMatrixView(false)} className={`p-1.5 rounded-md flex items-center transition ${!isMatrixView ? 'bg-indigo-50 text-indigo-600' : 'text-gray-400 hover:text-gray-600'}`} title="List View"><List className="w-4 h-4" /></button>
                <button onClick={() => setIsMatrixView(true)} className={`p-1.5 rounded-md flex items-center transition ${isMatrixView ? 'bg-indigo-50 text-indigo-600' : 'text-gray-400 hover:text-gray-600'}`} title="Eisenhower Matrix"><LayoutGrid className="w-4 h-4" /></button>
              </div>
            </div>
          )}

          {tasks.length > 0 ? (
            <div className="space-y-12">
              {isMatrixView ? (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <section className="bg-red-50/30 p-4 rounded-3xl border border-red-100">
                    <h3 className="font-bold text-red-900 mb-4">Do First (Urgent & Important)</h3>
                    <div className="space-y-3">
                      {q1.map(task => <TaskCard key={task.id} task={task} onExecute={handleExecute} onComplete={handleComplete} onFocus={t => setFocusTaskId(t.id)} onUpdate={handleUpdateTask} />)}
                      {q1.length === 0 && <div className="text-sm text-red-800/60 p-2 italic text-center">Empty</div>}
                    </div>
                  </section>
                  <section className="bg-indigo-50/30 p-4 rounded-3xl border border-indigo-100">
                    <h3 className="font-bold text-indigo-900 mb-4">Schedule (Important, Not Urgent)</h3>
                    <div className="space-y-3">
                      {q2.map(task => <TaskCard key={task.id} task={task} onExecute={handleExecute} onComplete={handleComplete} onFocus={t => setFocusTaskId(t.id)} onUpdate={handleUpdateTask} />)}
                      {q2.length === 0 && <div className="text-sm text-indigo-800/60 p-2 italic text-center">Empty</div>}
                    </div>
                  </section>
                  <section className="bg-amber-50/30 p-4 rounded-3xl border border-amber-100">
                    <h3 className="font-bold text-amber-900 mb-4">Quick Wins</h3>
                    <div className="space-y-3">
                      {q3.map(task => <TaskCard key={task.id} task={task} onExecute={handleExecute} onComplete={handleComplete} onFocus={t => setFocusTaskId(t.id)} onUpdate={handleUpdateTask} />)}
                      {q3.length === 0 && <div className="text-sm text-amber-800/60 p-2 italic text-center">Empty</div>}
                    </div>
                  </section>
                  <section className="bg-gray-50/50 p-4 rounded-3xl border border-gray-200">
                    <h3 className="font-bold text-gray-700 mb-4">Eliminate (Neither)</h3>
                    <div className="space-y-3">
                      {q4.map(task => <TaskCard key={task.id} task={task} onExecute={handleExecute} onComplete={handleComplete} onFocus={t => setFocusTaskId(t.id)} onUpdate={handleUpdateTask} />)}
                      {q4.length === 0 && <div className="text-sm text-gray-500/60 p-2 italic text-center">Empty</div>}
                    </div>
                  </section>
                </div>
              ) : (
                <>
                  {urgentTasks.length > 0 && (
                    <section>
                       <div className="flex items-center gap-2 mb-6">
                          <div className="w-2 rounded-full h-6 bg-red-500 mr-2"></div>
                          <h2 className="text-2xl font-bold tracking-tight text-gray-900">Urgent & High Priority</h2>
                       </div>
                       <div className="columns-1 sm:columns-2 md:columns-1 lg:columns-2 gap-4">
                          {urgentTasks.map(task => (
                            <div className="mb-4 break-inside-avoid" key={task.id}>
                              <TaskCard task={task} onExecute={handleExecute} onComplete={handleComplete} onFocus={t => setFocusTaskId(t.id)} onUpdate={handleUpdateTask} />
                            </div>
                          ))}
                       </div>
                    </section>
                  )}

                  {normalTasks.length > 0 && (
                    <section>
                       <div className="flex items-center gap-2 mb-6">
                          <div className="w-2 rounded-full h-6 bg-indigo-500 mr-2"></div>
                          <h2 className="text-2xl font-bold tracking-tight text-gray-900">Up Next</h2>
                       </div>
                       <div className="columns-1 sm:columns-2 md:columns-1 lg:columns-2 gap-4">
                          {normalTasks.map(task => (
                            <div className="mb-4 break-inside-avoid" key={task.id}>
                              <TaskCard task={task} onExecute={handleExecute} onComplete={handleComplete} onFocus={t => setFocusTaskId(t.id)} onUpdate={handleUpdateTask} />
                            </div>
                          ))}
                       </div>
                    </section>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="py-24 text-center">
               <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-indigo-50 mb-4">
                  <CheckCircle2 className="w-8 h-8 text-indigo-500" />
               </div>
               <h3 className="text-xl font-semibold text-gray-900 mb-2">Inbox Zero Achieved</h3>
               <p className="text-gray-500 max-w-sm mx-auto mb-6">Drop your thoughts in the brain dump above when you're ready to plan your next moves.</p>
               <button
                 onClick={loadSampleTasks}
                 className="px-6 py-2.5 bg-white border border-gray-200 text-gray-700 font-medium rounded-xl hover:bg-gray-50 shadow-sm transition-colors text-sm"
               >
                 Load sample tasks
               </button>
            </div>
          )}
        </div>
        
        <aside>
          <div className="sticky top-8 space-y-8">
            <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm flex flex-col gap-5">
              <div className="flex items-center gap-2 mb-2">
                <BarChart3 className="w-5 h-5 text-indigo-600" />
                <h2 className="font-bold text-gray-900 tracking-tight">Insights</h2>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-6">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">Done Today</div>
                  <div className="text-2xl font-bold text-gray-900">{todayCompleted.length}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">Focus Sprints</div>
                  <div className="text-2xl font-bold text-gray-900">{sprintCount}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">Active Streaks</div>
                  <div className="text-2xl font-bold text-gray-900">{activeHabitsCount}</div>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-1">Completed Rate</div>
                  <div className="text-2xl font-bold text-gray-900">{productivityScore}%</div>
                </div>
              </div>
            </div>

            <HabitTracker />
            <DailyPlanner tasks={tasks} />
            <BackupControls />
            
            {agentLogs.length > 0 && (
              <details className="bg-white rounded-3xl border border-gray-200 shadow-sm p-6 group">
                <summary className="font-bold text-gray-900 tracking-tight cursor-pointer flex items-center justify-between list-none">
                   Agent Activity
                   <span className="text-gray-400 group-open:rotate-180 transition-transform">▼</span>
                </summary>
                <div className="mt-4 space-y-3 max-h-48 overflow-y-auto pr-2 text-sm text-gray-600">
                  {agentLogs.map((log, i) => (
                    <div key={i} className="flex gap-2 border-b border-gray-50 pb-2 last:border-0">
                      <span className="text-xs text-indigo-400 whitespace-nowrap mt-0.5">
                        {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <span>{log.note}</span>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        </aside>
      </main>

      <FocusMode 
        task={focusTask}
        onClose={() => setFocusTaskId(null)}
        onCompleteTask={handleComplete}
        onUpdateSubtask={handleUpdateSubtask}
      />
      {showCapabilities && <CapabilityPanel status={aiStatus} onClose={() => setShowCapabilities(false)} />}
    </div>
  );
}
