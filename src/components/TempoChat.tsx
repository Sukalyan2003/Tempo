import React, { useEffect, useRef, useState } from 'react';
import { Bot, Check, ImagePlus, Loader2, Mic, MicOff, RotateCcw, Send, Sun, CalendarClock, X, CornerUpLeft } from 'lucide-react';
import Markdown from 'react-markdown';
import { useToast } from './ToastContext';
import { DraftTask, TaskPreview } from './TaskPreview';
import { ChatRoute } from '../chatRouting';

// Everything the model produces lands in this one thread: extracted tasks to
// review, answers, proposed changes, the daily brief and task guides. Buttons
// that change the board directly keep working where they are.
export type ChatMessage =
  | { id: string; role: 'user'; text: string; route?: ChatRoute; image?: boolean }
  | { id: string; role: 'tempo'; kind: 'thinking'; label: string }
  | { id: string; role: 'tempo'; kind: 'answer' | 'info' | 'error'; text: string }
  | { id: string; role: 'tempo'; kind: 'tasks'; drafts: DraftTask[]; warnings: string[]; status: 'pending' | 'added' | 'discarded'; added?: number }
  | { id: string; role: 'tempo'; kind: 'proposal'; actions: any[]; summaries: string[]; status: 'pending' | 'approved' | 'rejected' }
  | { id: string; role: 'tempo'; kind: 'brief'; text: string }
  | { id: string; role: 'tempo'; kind: 'draft'; taskId: string; title: string; text: string; saved: boolean };

interface TempoChatProps {
  messages: ChatMessage[];
  busy: boolean;
  hasTasks: boolean;
  visionAvailable: boolean;
  onSend: (text: string) => void;
  onReroute: (messageId: string) => void;
  onImage: (base64: string, mimeType: string) => void;
  onConfirmTasks: (messageId: string, drafts: DraftTask[]) => void;
  onDiscardTasks: (messageId: string) => void;
  onApprove: (messageId: string) => void;
  onReject: (messageId: string) => void;
  onSaveDraft: (messageId: string) => void;
  onBrief: () => void;
  onPlanDay: () => void;
  onClear: () => void;
}

const bubble = 'rounded-2xl px-4 py-3 text-sm';

export function TempoChat(props: TempoChatProps) {
  const { messages, busy, hasTasks, visionAvailable } = props;
  const { addToast } = useToast();
  const [text, setText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const recognitionRef = useRef<any>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const thread = threadRef.current;
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [messages]);

  const send = (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!text.trim() || busy) return;
    props.onSend(text.trim());
    setText('');
  };

  const toggleRecording = () => {
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
      addToast('Speech recognition is not supported in this browser.', 'error');
      return;
    }
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
      return;
    }
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = () => setIsRecording(true);
    recognition.onresult = (event: any) => {
      let finalTranscript = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) finalTranscript += event.results[i][0].transcript + ' ';
      }
      if (finalTranscript) setText(prev => prev + (prev.endsWith(' ') || !prev ? '' : ' ') + finalTranscript);
    };
    recognition.onerror = () => setIsRecording(false);
    recognition.onend = () => setIsRecording(false);
    recognitionRef.current = recognition;
    recognition.start();
  };

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    if (!visionAvailable) {
      addToast('Image extraction needs an installed model with image support.', 'error');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      addToast('Use a JPEG, PNG, or WebP image.', 'error');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      addToast('Image must be under 8 MB.', 'error');
      return;
    }
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
      const outputType = file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      props.onImage(canvas.toDataURL(outputType, 0.88).split(',')[1], outputType);
      URL.revokeObjectURL(image.src);
    };
    image.onerror = () => addToast('The selected image could not be decoded.', 'error');
    image.src = URL.createObjectURL(file);
  };

  const renderTempo = (message: Exclude<ChatMessage, { role: 'user' }>) => {
    switch (message.kind) {
      case 'thinking':
        return <div className={`${bubble} bg-gray-50 text-gray-500 flex items-center gap-2`}><Loader2 className="w-4 h-4 animate-spin" />{message.label}</div>;
      case 'answer':
        return <div className={`${bubble} bg-indigo-50/60 text-indigo-950 prose prose-sm prose-indigo max-w-none`}><Markdown>{message.text}</Markdown></div>;
      case 'info':
        return <div className={`${bubble} bg-gray-50 text-gray-600`}>{message.text}</div>;
      case 'error':
        return <div className={`${bubble} bg-red-50 text-red-800`} role="alert">{message.text}</div>;
      case 'brief':
        return (
          <div className={`${bubble} bg-amber-50 border border-amber-100 text-gray-900 prose prose-sm prose-amber max-w-none`}>
            <div className="not-prose flex items-center gap-2 mb-2 text-amber-800 font-semibold"><Sun className="w-4 h-4" />Daily brief</div>
            <Markdown>{message.text}</Markdown>
          </div>
        );
      case 'draft':
        return (
          <div className={`${bubble} bg-white border border-gray-200`}>
            <div className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">Guide for: {message.title}</div>
            <div className="prose prose-sm prose-indigo max-w-none"><Markdown>{message.text}</Markdown></div>
            <div className="mt-3 flex justify-end">
              {message.saved
                ? <span className="text-xs text-emerald-700 inline-flex items-center gap-1"><Check className="w-3.5 h-3.5" />Saved to the task</span>
                : <button type="button" onClick={() => props.onSaveDraft(message.id)} className="px-3 py-1.5 rounded-lg text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700">Save draft to task</button>}
            </div>
          </div>
        );
      case 'tasks':
        if (message.status === 'pending') {
          return <TaskPreview drafts={message.drafts} warnings={message.warnings} onConfirm={drafts => props.onConfirmTasks(message.id, drafts)} onDiscard={() => props.onDiscardTasks(message.id)} />;
        }
        return <div className={`${bubble} bg-gray-50 text-gray-600`}>{message.status === 'added' ? `Added ${message.added} ${message.added === 1 ? 'task' : 'tasks'} to the board.` : 'Discarded; nothing was added.'}</div>;
      case 'proposal':
        return (
          <div className={`${bubble} bg-amber-50 border border-amber-200`}>
            <p className="text-amber-900 font-medium mb-2">Tempo proposes:</p>
            <ul className="space-y-1 mb-3 text-amber-900">{message.summaries.map((summary, index) => <li key={index}>• {summary}</li>)}</ul>
            {message.status === 'pending' ? (
              <div className="flex gap-2">
                <button type="button" onClick={() => props.onApprove(message.id)} className="flex-1 px-3 py-2 rounded-xl bg-amber-600 text-white text-sm font-medium hover:bg-amber-700 inline-flex items-center justify-center gap-1"><Check className="w-4 h-4" />Approve</button>
                <button type="button" onClick={() => props.onReject(message.id)} className="flex-1 px-3 py-2 rounded-xl bg-white border border-gray-200 text-gray-700 text-sm font-medium hover:bg-gray-50 inline-flex items-center justify-center gap-1"><X className="w-4 h-4" />Reject</button>
              </div>
            ) : <p className="text-xs text-amber-800">{message.status === 'approved' ? 'Approved and applied.' : 'Rejected; nothing changed.'}</p>}
          </div>
        );
    }
  };

  return (
    <section aria-label="Tempo chat" className="bg-white rounded-3xl border border-gray-200 shadow-sm flex flex-col">
      <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-3">
        <div className="flex items-center gap-2">
          <Bot className="w-5 h-5 text-indigo-600" />
          <h2 className="font-bold text-gray-900 tracking-tight">Tempo</h2>
        </div>
        {messages.length > 0 && (
          <button type="button" onClick={props.onClear} disabled={busy} className="text-xs text-gray-500 hover:text-gray-800 inline-flex items-center gap-1 disabled:opacity-50"><RotateCcw className="w-3.5 h-3.5" />Clear chat</button>
        )}
      </div>

      <div ref={threadRef} className="px-6 space-y-3 max-h-[28rem] overflow-y-auto" aria-live="polite">
        {messages.length === 0 && (
          <p className="text-sm text-gray-500 pb-2">
            Write what is on your mind. New things to do become tasks you review before they are added; questions and
            changes to your board are answered here. Everything runs on your local model.
          </p>
        )}
        {messages.map(message => message.role === 'user' ? (
          <div key={message.id} className="flex flex-col items-end gap-1">
            <div className={`${bubble} bg-indigo-600 text-white max-w-[85%] whitespace-pre-wrap`}>{message.image ? 'Image sent for task extraction' : message.text}</div>
            {message.route && !message.image && (
              <div className="text-[11px] text-gray-400 flex items-center gap-2">
                <span>{message.route === 'tasks' ? 'Read as new tasks' : 'Read as a question or change'}</span>
                <button type="button" disabled={busy} onClick={() => props.onReroute(message.id)} className="underline hover:text-gray-700 disabled:opacity-50">
                  {message.route === 'tasks' ? 'ask instead' : 'make tasks instead'}
                </button>
                <button type="button" disabled={busy} onClick={() => setText(message.text)} title="Edit and resend" aria-label="Edit and resend" className="hover:text-gray-700 disabled:opacity-50"><CornerUpLeft className="w-3 h-3" /></button>
              </div>
            )}
          </div>
        ) : (
          <div key={message.id} className="max-w-[92%]">{renderTempo(message)}</div>
        ))}
      </div>

      <form onSubmit={send} className="p-4 mt-3 border-t border-gray-100">
        <textarea
          aria-label="Message Tempo"
          value={text}
          onChange={event => setText(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) send(event); }}
          rows={3}
          placeholder="E.g. pay the electricity bill by Friday and buy groceries tonight - or ask: what is most urgent?"
          className="w-full resize-none rounded-2xl border border-gray-200 bg-gray-50/60 px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={props.onBrief} disabled={busy || !hasTasks} title={hasTasks ? 'Daily brief in the chat' : 'Add a task first'} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-medium bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 disabled:opacity-50"><Sun className="w-4 h-4" />Daily brief</button>
          <button type="button" onClick={props.onPlanDay} disabled={busy || !hasTasks} title={hasTasks ? 'Build today\'s plan in the planner' : 'Add a task first'} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"><CalendarClock className="w-4 h-4" />Plan my day</button>
          <div className="ml-auto flex items-center gap-1.5">
            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleFile} aria-label="Image of a list" />
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={busy || !visionAvailable} title={visionAvailable ? 'Extract tasks from an image' : 'Needs a model with image support'} aria-label="Attach image" className="p-2 rounded-xl text-gray-500 hover:bg-gray-100 disabled:opacity-40"><ImagePlus className="w-5 h-5" /></button>
            <button type="button" onClick={toggleRecording} disabled={busy} title={isRecording ? 'Stop voice typing' : 'Voice typing'} aria-label={isRecording ? 'Stop voice typing' : 'Voice typing'} className={`p-2 rounded-xl ${isRecording ? 'bg-red-100 text-red-600' : 'text-gray-500 hover:bg-gray-100'}`}>{isRecording ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}</button>
            <button type="submit" disabled={!text.trim() || busy} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}Send
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
