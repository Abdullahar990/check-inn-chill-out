// What the scripts for keys share. Keys go from one program to the next and are never shown.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

export const SITE = 'https://abdullah-check-inn.vercel.app';
const PROJECT = 'dgtjyvclirxmxzqtqxrt'; // portfolio-demos

export const run = (command, args, input) => execFileSync(command, args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 1e7 });

export function save(name, value) {
  const file = '.env.local';
  const rest = readFileSync(file, 'utf8').split('\n').filter((line) => line && !line.startsWith(`${name}=`));
  writeFileSync(file, `${[...rest, `${name}=${value}`].join('\n')}\n`, { mode: 0o600 });
  run('vercel', ['env', 'add', name, '--environment', 'production,preview', '--force', '--sensitive', '--yes'], value);
  console.log(`${name}: saved in ${file} and on Vercel`);
}

export const sql = (text) => run('supabase', ['db', 'query', `--remote=${PROJECT}`, '--yes', text]);
export const redeploy = () => { run('vercel', ['redeploy', SITE.slice(8), '--environment', 'production']); console.log('Redeployed.'); };
