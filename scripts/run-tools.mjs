import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env');
if (!existsSync(envPath)) throw new Error('Missing .env. Run `npm run setup:local` first.');
process.loadEnvFile(envPath);
if (!process.env.TEMPO_TOOLS_TOKEN) throw new Error('TEMPO_TOOLS_TOKEN is missing from .env.');

const executable = process.platform === 'win32' ? 'uv.exe' : 'uv';
const child = spawn(executable, ['run', '--project', 'tools', 'tempo-tools'], { cwd: root, env: process.env, stdio: 'inherit' });
child.once('error', (error) => { console.error(`Could not start the Python tool service: ${error.message}`); process.exitCode = 1; });
child.once('exit', (code, signal) => { if (signal) process.kill(process.pid, signal); else process.exitCode = code ?? 1; });
