// Local backup of everything Tempo keeps in browser storage. Tempo has no server-side
// store, so this file is the only copy outside the browser profile.

export const BACKUP_VERSION = 1;
const PREFIX = 'tempo_';

export interface TempoBackup {
  app: 'tempo';
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  data: Record<string, unknown>;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

function tempoKeys(storage: StorageLike): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (key && key.startsWith(PREFIX)) keys.push(key);
  }
  return keys;
}

export function buildBackup(storage: StorageLike, now = new Date()): TempoBackup {
  const data: Record<string, unknown> = {};
  for (const key of tempoKeys(storage)) {
    const raw = storage.getItem(key);
    if (raw === null) continue;
    try {
      data[key] = JSON.parse(raw);
    } catch {
      // A value Tempo cannot read is not worth carrying into a backup.
    }
  }
  return { app: 'tempo', version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}

function isTaskList(value: unknown): boolean {
  return Array.isArray(value)
    && value.every(item => item !== null && typeof item === 'object' && typeof (item as { title?: unknown }).title === 'string');
}

export function parseBackup(text: string): TempoBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const backup = parsed as Partial<TempoBackup> | null;
  if (!backup || typeof backup !== 'object' || backup.app !== 'tempo') throw new Error('This file is not a Tempo backup.');
  if (backup.version !== BACKUP_VERSION) throw new Error(`Unsupported backup version: ${String(backup.version)}.`);
  const data = backup.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The backup has no data section.');
  if (Object.keys(data).some(key => !key.startsWith(PREFIX))) throw new Error('The backup contains keys that do not belong to Tempo.');
  for (const key of ['tempo_tasks', 'tempo_done']) {
    if (key in data && !isTaskList(data[key])) throw new Error(`The backup's ${key} list is malformed.`);
  }
  return {
    app: 'tempo',
    version: BACKUP_VERSION,
    exportedAt: typeof backup.exportedAt === 'string' ? backup.exportedAt : '',
    data: data as Record<string, unknown>,
  };
}

export function describeBackup(backup: TempoBackup): string {
  const count = (key: string) => (Array.isArray(backup.data[key]) ? (backup.data[key] as unknown[]).length : 0);
  const exported = Number.isFinite(Date.parse(backup.exportedAt)) ? new Date(backup.exportedAt).toLocaleString() : 'unknown time';
  return `${count('tempo_tasks')} open and ${count('tempo_done')} completed tasks, exported ${exported}`;
}

// Replaces all Tempo data: keys missing from the backup are removed so the result
// matches the backup exactly.
export function restoreBackup(storage: StorageLike, backup: TempoBackup): void {
  for (const key of tempoKeys(storage)) storage.removeItem(key);
  for (const [key, value] of Object.entries(backup.data)) storage.setItem(key, JSON.stringify(value));
}
