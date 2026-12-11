// Self-test of the feel probes (sound S, gameplay G) on trusted inputs, in the verified container:
// a dev reference game as is (no sound), and the same game with a known-good sound layer injected.
//   node benchmark/minigames/feel-selftest.mjs [--task moth-pairs]
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { evaluateInContainer } from './container.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const { values } = parseArgs({ options: { task: { type: 'string', default: 'moth-pairs' } } });
const taskDir = join(HERE, 'tasks', values.task);
const work = join(HERE, '..', '..', '.goalkernel', 'feel-selftest', values.task);
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

const SOUND = `<button id="mute" type="button" aria-pressed="false" style="position:fixed;right:6px;bottom:6px;min-width:44px;min-height:44px">Sound on</button>
<script>(() => {
  let ctx = null, master = null, muted = false;
  try { muted = localStorage.getItem('ak-selftest-mute') === '1'; } catch {}
  const mb = document.getElementById('mute');
  const label = () => { mb.textContent = muted ? 'Sound off' : 'Sound on'; mb.setAttribute('aria-pressed', String(muted)); };
  label();
  const ensure = () => { if (!ctx) { ctx = new AudioContext(); master = ctx.createGain(); master.gain.value = 0.3; master.connect(ctx.destination); } return ctx; };
  const tone = (f, d = 0.08, at = 0, wave = 'triangle') => {
    if (muted) return;
    const c = ensure(), o = c.createOscillator(), g = c.createGain();
    o.type = wave; o.frequency.value = f; g.gain.setValueAtTime(0.6, c.currentTime + at); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + at + d);
    o.connect(g).connect(master); o.start(c.currentTime + at); o.stop(c.currentTime + at + d + 0.02);
  };
  mb.addEventListener('click', (e) => { e.stopPropagation(); muted = !muted; try { localStorage.setItem('ak-selftest-mute', muted ? '1' : '0'); } catch {} label(); });
  let last = '';
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b === mb) return;
    const idx = b.parentNode ? [...b.parentNode.children].indexOf(b) : 0;
    setTimeout(() => {
      const st = (document.getElementById('status')?.textContent || '').toLowerCase();
      if (/won|win|clear|solved/.test(st) && st !== last) { tone(523, 0.12, 0, 'sine'); tone(659, 0.12, 0.1, 'sine'); tone(784, 0.2, 0.2, 'sine'); }
      else if (/lost|fail/.test(st)) tone(150, 0.25, 0, 'sawtooth');
      else tone(330 + 40 * (idx % 6));
      last = st;
    }, 0);
  }, true);
  document.addEventListener('visibilitychange', () => { if (ctx) (document.hidden ? ctx.suspend() : ctx.resume()); });
})();</script>`;

const ref = readFileSync(join(taskDir, 'reference.html'), 'utf8');
const variants = { silent: ref, sound: ref.replace(/<\/body>/i, SOUND + '\n</body>') };
for (const [name, html] of Object.entries(variants)) {
  const f = join(work, `${name}.html`);
  writeFileSync(f, html);
  const r = evaluateInContainer({ taskDir, candidate: f, out: join(work, name), feel: true });
  console.log(JSON.stringify({ variant: name, passed: r.passed, total: r.total, wall: Math.round(r.wall), feel: r.feel ?? r.error }, null, 1));
}
