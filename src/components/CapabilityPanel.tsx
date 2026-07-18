import { AiStatus, CapabilityState } from '../types';
import { CheckCircle2, CircleAlert, CircleX, X } from 'lucide-react';

interface CapabilityPanelProps { status: AiStatus | null; onClose: () => void }

const future: Array<[string, CapabilityState, string]> = [
  ['Brain-dump parsing', 'degraded', 'Available locally; smaller models may be less accurate.'],
  ['Priority and deadline inference', 'degraded', 'Validated locally; deterministic date resolution is planned.'],
  ['Subtask generation', 'degraded', 'Schema constrained; quality depends on the installed model.'],
  ['Daily scheduling', 'degraded', 'Available; deterministic capacity scheduling is planned.'],
  ['Draft generation', 'available', 'Local generation without current web knowledge.'],
  ['Agent task commands', 'degraded', 'Bounded to three validated proposals and requires confirmation.'],
  ['Current facts and citations', 'unavailable', 'Offline mode has no search or grounding provider.'],
  ['PDF extraction and OCR', 'unavailable', 'Requires the optional document capability pack.'],
  ['Fully local voice input', 'unavailable', 'Browser speech recognition may use an online service. Local Whisper is planned.'],
  ['Semantic memory', 'unavailable', 'Optional local embedding index is planned.'],
  ['Calendar and scoped files', 'unavailable', 'Permission-gated capability packs are planned.'],
  ['Email, messages, and external writes', 'unavailable', 'Disabled until preview and per-call consent are implemented.'],
  ['Multi-device access', 'unavailable', 'Strict offline Tempo binds to loopback.'],
];

const icons = { available: CheckCircle2, degraded: CircleAlert, unavailable: CircleX };
const colors = { available: 'text-emerald-600 bg-emerald-50', degraded: 'text-amber-600 bg-amber-50', unavailable: 'text-gray-500 bg-gray-100' };

export function CapabilityPanel({ status, onClose }: CapabilityPanelProps) {
  const visionState: CapabilityState = status?.vision ? 'available' : 'unavailable';
  const localToolsReady = Boolean(status?.localTools?.available);
  const rows: Array<[string, CapabilityState, string]> = [
    ['Ollama text model', status?.text ? 'available' : 'unavailable', status?.detail || 'Checking local Ollama…'],
    ['Image extraction', visionState, status?.vision ? `Ready with ${status.visionModel}.` : `Install ${status?.visionModel || 'the configured vision model'} to enable.`],
    ['Deterministic local tools', localToolsReady ? 'available' : 'unavailable', localToolsReady ? 'The authenticated loopback date, schedule, and scoped-file service is ready.' : 'Start the optional Python tool service to enable deterministic helpers.'],
    ...future,
  ];
  return (
    <div className="fixed inset-0 z-50 bg-gray-950/40 backdrop-blur-sm p-4 overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="capabilities-title">
      <div className="max-w-3xl mx-auto my-6 bg-white rounded-3xl shadow-2xl border border-gray-200">
        <div className="p-6 border-b border-gray-100 flex items-start justify-between gap-4">
          <div><h2 id="capabilities-title" className="text-2xl font-bold">Local capabilities</h2><p className="text-sm text-gray-500 mt-1">Offline is the default. Unavailable features never run silently.</p></div>
          <button onClick={onClose} aria-label="Close capabilities" className="p-2 text-gray-500 hover:bg-gray-100 rounded-xl"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6 space-y-3">
          {rows.map(([name, state, detail]) => { const Icon = icons[state]; return (
            <div key={name} className="flex gap-3 p-3 rounded-2xl border border-gray-100">
              <div className={`p-2 h-fit rounded-xl ${colors[state]}`}><Icon className="w-4 h-4" /></div>
              <div><div className="font-medium text-gray-900">{name} <span className="ml-1 text-xs uppercase tracking-wide text-gray-400">{state}</span></div><p className="text-sm text-gray-500 mt-0.5">{detail}</p></div>
            </div>
          ); })}
        </div>
      </div>
    </div>
  );
}
