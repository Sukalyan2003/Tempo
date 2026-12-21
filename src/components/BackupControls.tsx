import React, { useRef } from 'react';
import { Download, Upload } from 'lucide-react';
import { useToast } from './ToastContext';
import { buildBackup, describeBackup, parseBackup, restoreBackup } from '../backup';

export function BackupControls() {
  const { addToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const exportBackup = () => {
    try {
      const backup = buildBackup(window.localStorage);
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `tempo-backup-${backup.exportedAt.slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      addToast(`Backup saved: ${describeBackup(backup)}`, 'success');
    } catch (error: any) {
      addToast(`Backup failed: ${error.message}`, 'error');
    }
  };

  const importBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    try {
      const backup = parseBackup(await file.text());
      if (!window.confirm(`Replace everything in Tempo with this backup (${describeBackup(backup)})? Current tasks and history will be overwritten.`)) return;
      restoreBackup(window.localStorage, backup);
      window.location.reload();
    } catch (error: any) {
      addToast(`Import failed: ${error.message}`, 'error');
    }
  };

  return (
    <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm">
      <h2 className="font-bold text-gray-900 tracking-tight mb-1">Backup</h2>
      <p className="text-sm text-gray-500 mb-4">Tasks are stored only in this browser. Export a file to keep a copy.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={exportBackup} className="flex items-center gap-2 px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Download className="w-4 h-4" /> Export backup
        </button>
        <button type="button" onClick={() => fileInputRef.current?.click()} className="flex items-center gap-2 px-3 py-2 bg-white border border-gray-200 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Upload className="w-4 h-4" /> Import backup
        </button>
        <input ref={fileInputRef} type="file" accept="application/json,.json" className="hidden" aria-label="Backup file" onChange={importBackup} />
      </div>
    </div>
  );
}
