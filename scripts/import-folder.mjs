#!/usr/bin/env node
// Upload a whole folder of samples (e.g. ~/Splice) straight into your Sample Boy library.
// Same rules as the app's Import screen: it reads BPM / key / type / pack from the names,
// and skips anything already in your library (same file name + same size).
//
//   node scripts/import-folder.mjs                # defaults to ~/Splice
//   node scripts/import-folder.mjs ~/Music/Packs  # any folder
//
// It signs in as you (email + Sample Boy password), so files land in your own account.
// Set SB_EMAIL / SB_PASSWORD to skip the prompts. Needs Node 18+.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');

// Reuse the app's own metadata parser so imports look identical to the in-app ones.
const grab = (re, what) => { const m = html.match(re); if (!m) throw new Error('Could not find ' + what + ' in index.html'); return m[0]; };
const src = [
  grab(/const CATS=\[[\s\S]*?\]\];/, 'CATS'),
  grab(/const AUD_EXT=.*?;\n/s, 'AUD_EXT'),
  grab(/const IPC=\{[^}]*\};/, 'IPC'),
  grab(/function impMeta\(file,rel\)\{.*?dupe:false\}\}/s, 'impMeta'),
].join('\n') + '\nreturn {impMeta,AUD_EXT};';
const { impMeta, AUD_EXT } = new Function(src)();

const SB_URL = grab(/sbUrl:'([^']+)'/, 'sbUrl').match(/'([^']+)'/)[1];
const SB_KEY = grab(/DEF_DB=\{[^}]*sbKey:'([^']+)'/, 'sbKey').match(/sbKey:'([^']+)'/)[1];

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q, hidden) => new Promise(res => {
  if (!hidden) return rl.question(q, a => res(a.trim()));
  process.stdout.write(q);
  const onData = ch => { if (/[\r\n\u0004]/.test(String(ch))) process.stdin.removeListener('data', onData); else readline.moveCursor(process.stdout, -1, 0); };
  process.stdin.on('data', onData);
  rl.question('', a => { process.stdout.write('\n'); res(a); });
});

const root = path.resolve((process.argv[2] || '~/Splice').replace(/^~(?=$|\/)/, os.homedir()));
if (!fs.existsSync(root)) { console.error('Folder not found:', root); process.exit(1); }

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (AUD_EXT.test(e.name)) out.push(p);
  }
  return out;
}

const email = process.env.SB_EMAIL || await ask('Sample Boy email: ');
const password = process.env.SB_PASSWORD || await ask('Sample Boy password: ', true);
rl.close();

const auth = await fetch(`${SB_URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }).then(r => r.json());
if (!auth.access_token) { console.error('Sign-in failed:', auth.error_description || auth.msg || JSON.stringify(auth)); process.exit(1); }
const H = { apikey: SB_KEY, Authorization: 'Bearer ' + auth.access_token };
const uid = auth.user.id;

const have = await fetch(`${SB_URL}/rest/v1/samples?select=src_name,bytes&limit=100000`, { headers: H }).then(r => r.json());
const fp = (name, bytes) => name && bytes ? String(name).split('/').pop().toLowerCase() + '|' + bytes : null;
const seen = new Set(have.map(s => fp(s.src_name, s.bytes)).filter(Boolean));

const files = walk(root);
const todo = [];
let dupes = 0, tooBig = 0;
for (const f of files) {
  const size = fs.statSync(f).size;
  if (size > 45e6) { tooBig++; continue; }
  const key = fp(path.basename(f), size);
  if (seen.has(key)) { dupes++; continue; }
  seen.add(key);
  const rel = path.relative(path.dirname(root), f);
  todo.push({ f, size, meta: impMeta({ name: path.basename(f), size, type: '' }, rel) });
}
console.log(`${files.length} audio files · ${dupes} already in your library · ${tooBig} over 45 MB · ${todo.length} to upload`);

let done = 0, failed = 0, i = 0;
async function one(t) {
  const m = t.meta, p = `${uid}/${crypto.randomBytes(8).toString('hex')}.${m.ext}`;
  const up = await fetch(`${SB_URL}/storage/v1/object/samples/${p}`, { method: 'POST', headers: { ...H, 'Content-Type': m.mime }, body: fs.readFileSync(t.f) });
  if (!up.ok) throw new Error('upload ' + up.status + ' ' + (await up.text()).slice(0, 120));
  const row = await fetch(`${SB_URL}/rest/v1/samples`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ name: m.name, path: p, mime: m.mime, root_note: m.root, kind: 'import', category: m.cat, bpm: m.bpm, key: m.key, loop: m.loop, pack: m.pack, bytes: t.size, src_name: m.src }) });
  if (!row.ok) throw new Error('save ' + row.status + ' ' + (await row.text()).slice(0, 120));
}
async function worker() {
  while (i < todo.length) {
    const t = todo[i++];
    try { await one(t); done++; } catch (e) { failed++; console.log('  ✗', path.basename(t.f), '—', e.message); }
    if ((done + failed) % 25 === 0 || done + failed === todo.length) console.log(`  ${done + failed}/${todo.length}`);
  }
}
await Promise.all([1, 2, 3, 4].map(worker));
console.log(`Done: ${done} added${failed ? `, ${failed} failed` : ''}. Reopen Sample Boy's Library to see them.`);
