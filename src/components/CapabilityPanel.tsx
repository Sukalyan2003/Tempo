import { AiStatus, CapabilityState } from '../types';
import { CheckCircle2, CircleAlert, CircleX, X } from 'lucide-react';

interface CapabilityPanelProps { status: AiStatus | null; onClose: () => void }
type CapabilityRow = [string, CapabilityState, string];

const icons = { available: CheckCircle2, degraded: CircleAlert, unavailable: CircleX };
const colors = { available: 'text-emerald-600 bg-emerald-50', degraded: 'text-amber-600 bg-amber-50', unavailable: 'text-gray-500 bg-gray-100' };

export function CapabilityPanel({ status, onClose }: CapabilityPanelProps) {
  const toolAvailable = (name: string) => Boolean(status?.localTools?.available && status.localTools.tools.some((tool) => tool.name === name && tool.available));
  const dateReady = toolAvailable('datetime.resolve.v1');
  const scheduleReady = toolAvailable('schedule.build.v1');
  const rows: CapabilityRow[] = [
    ['Brain-dump parsing', status?.text ? 'degraded' : 'unavailable', status?.text ? 'Available locally with schema validation; smaller models may be less accurate.' : 'Install a compatible chat model in Ollama, or select an installed model.'],
    ['Priority and urgency inference', status?.text ? 'degraded' : 'unavailable', 'Model inference is range-checked, but smaller models can classify inconsistently.'],
    ['Deadline extraction', status?.text && dateReady ? 'degraded' : 'unavailable', dateReady ? 'Relative dates use a deterministic resolver; unsupported phrases are removed with a warning.' : 'Start the Python tool service to verify relative dates.'],
    ['Subtask generation', status?.text ? 'degraded' : 'unavailable', 'Schema constrained; detail and repetition still depend on the installed model.'],
    ['Daily scheduling', scheduleReady ? 'available' : 'unavailable', scheduleReady ? 'Capacity, estimates, urgency, deadlines, breaks, and manual fixed commitments are calculated deterministically.' : 'Start the Python tool service to build feasible schedules.'],
    ['Draft generation', status?.text ? 'available' : 'unavailable', 'Local generation is available without current web knowledge.'],
    ['Agent task commands', status?.tools ? 'degraded' : 'unavailable', 'Bounded to three validated proposals; task mutations still require confirmation.'],
    ['Current facts', 'unavailable', 'Offline mode has no internet search capability.'],
    ['Real links and citations', 'unavailable', 'No source-tracked search and retrieval pipeline is installed.'],
    ['Image extraction', status?.vision ? 'available' : 'unavailable', status?.vision ? `Ready with ${status.visionModel}; images are resized and the shared model stays warm for ten minutes.` : 'Select an installed model with image support to enable.'],
    ['PDF extraction', 'unavailable', 'PDFs require native text extraction; they are not sent through image upload.'],
    ['Scanned-document OCR', 'unavailable', 'The local OCR capability pack is not implemented.'],
    ['Voice input', 'unavailable', 'Browser recognition is not guaranteed offline; local Whisper is not implemented.'],
    ['Semantic memory', 'unavailable', 'The optional local embedding index is not implemented.'],
    ['Manual availability', scheduleReady ? 'available' : 'unavailable', scheduleReady ? 'Classes and appointments can be reserved locally so generated work cannot overlap them.' : 'Saved commitments remain local, but scheduling around them requires the Python tool service.'],
    ['Calendar connectors', 'unavailable', 'No local ICS import or optional CalDAV synchronization is implemented.'],
    ['Email or message actions', 'unavailable', 'No permission-gated external action layer is implemented.'],
    ['Local file assistance', 'unavailable', 'Low-level scoped tools exist, but the required picker, preview, and approval workflow is not implemented.'],
    ['Multi-device access', 'unavailable', 'Strict offline Tempo binds to loopback.'],
    ['Cloud deployment', 'unavailable', 'Intentionally excluded from the local Ollama deployment profile.'],
    ['Parallel AI requests', 'degraded', `Inference is serialized for limited VRAM. ${status?.queue.running ? 'One request is running' : 'No request is running'}; ${status?.queue.pending ?? 0} queued.`],
    ['Local-model output quality', 'degraded', 'Smaller quantized models can be inconsistent; validation and deterministic helpers reduce failure modes.'],
  ];
  return (
    <div className="fixed inset-0 z-50 bg-gray-950/40 backdrop-blur-sm p-4 overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="capabilities-title">
      <div className="max-w-3xl mx-auto my-6 bg-white rounded-3xl shadow-2xl border border-gray-200">
        <div className="p-6 border-b border-gray-100 flex items-start justify-between gap-4">
          <div><h2 id="capabilities-title" className="text-2xl font-bold">Local capabilities</h2><p className="text-sm text-gray-500 mt-1">Offline is the default. Unavailable features never run silently.</p></div>
          <button onClick={onClose} aria-label="Close capabilities" className="p-2 text-gray-500 hover:bg-gray-100 rounded-xl"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-6 py-4 border-b border-gray-100 text-sm text-gray-600 grid sm:grid-cols-2 gap-2">
          <div><span className="font-medium text-gray-900">Model:</span> {status ? status.model || 'none selected' : 'checking'}</div>
          <div><span className="font-medium text-gray-900">Digest:</span> {status?.modelDigest ? status.modelDigest.slice(0, 19) : 'unavailable'}</div>
          <div><span className="font-medium text-gray-900">Prompt:</span> {status?.promptVersion || 'unavailable'}</div>
          <div><span className="font-medium text-gray-900">Last inference:</span> {status?.lastInference ? `${status.lastInference.outcome}, ${status.lastInference.latencyMs} ms` : 'none this session'}</div>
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
