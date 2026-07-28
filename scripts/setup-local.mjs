import { randomBytes } from 'node:crypto';
import { chmod, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, '.env');
const example = path.join(root, '.env.example');

if (existsSync(target)) {
  console.log('Local .env already exists; preserving it unchanged.');
  process.exit(0);
}

const template = await readFile(example, 'utf8');
const token = randomBytes(32).toString('hex');
const content = template.replace(/^TEMPO_TOOLS_TOKEN=.*$/m, `TEMPO_TOOLS_TOKEN=${token}`);
if (content === template) throw new Error('TEMPO_TOOLS_TOKEN placeholder is missing from .env.example.');

await writeFile(target, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
await chmod(target, 0o600).catch(() => undefined);
console.log('Created ignored local .env with a random loopback tool token.');
