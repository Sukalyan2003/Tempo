import { describe, it, expect, beforeEach } from 'vitest';
import { buildBackup, describeBackup, parseBackup, restoreBackup } from '../backup';

function memoryStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    get length() { return store.size; },
    key: (index: number) => [...store.keys()][index] ?? null,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    dump: () => Object.fromEntries(store),
  };
}

describe('backup', () => {
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    storage = memoryStorage({
      tempo_tasks: JSON.stringify([{ id: '1', title: 'Pay bill', priority: 'High', urgency: 8, subtasks: [] }]),
      tempo_done: JSON.stringify([]),
      tempo_sprints: '3',
      tempo_broken: '{not json',
      other_app: JSON.stringify({ keep: true }),
    });
  });

  it('exports only readable Tempo keys', () => {
    const backup = buildBackup(storage, new Date('2026-11-14T10:00:00Z'));
    expect(backup).toMatchObject({ app: 'tempo', version: 1, exportedAt: '2026-11-14T10:00:00.000Z' });
    expect(Object.keys(backup.data).sort()).toEqual(['tempo_done', 'tempo_sprints', 'tempo_tasks']);
    expect(describeBackup(backup)).toContain('1 open and 0 completed tasks');
  });

  it('round-trips through JSON and replaces existing Tempo data without touching other keys', () => {
    const text = JSON.stringify(buildBackup(storage));
    const target = memoryStorage({ tempo_tasks: '[]', tempo_habits: '[{"id":"h"}]', other_app: '"mine"' });
    restoreBackup(target, parseBackup(text));
    expect(JSON.parse(target.dump().tempo_tasks)).toEqual([{ id: '1', title: 'Pay bill', priority: 'High', urgency: 8, subtasks: [] }]);
    expect(target.dump().tempo_sprints).toBe('3');
    expect(target.dump()).not.toHaveProperty('tempo_habits');
    expect(target.dump().other_app).toBe('"mine"');
  });

  it.each([
    ['not json', 'not valid JSON'],
    [JSON.stringify({ app: 'other', version: 1, data: {} }), 'not a Tempo backup'],
    [JSON.stringify({ app: 'tempo', version: 2, data: {} }), 'Unsupported backup version'],
    [JSON.stringify({ app: 'tempo', version: 1, data: [] }), 'no data section'],
    [JSON.stringify({ app: 'tempo', version: 1, data: { foreign_key: 1 } }), 'do not belong to Tempo'],
    [JSON.stringify({ app: 'tempo', version: 1, data: { tempo_tasks: [{ id: 'x' }] } }), 'tempo_tasks list is malformed'],
  ])('rejects a bad file: %s', (text, message) => {
    expect(() => parseBackup(text)).toThrowError(message);
  });
});
