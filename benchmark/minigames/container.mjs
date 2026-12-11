// Run the mini-game harness inside the verified Linux browser container.
// Candidate code (model output) never executes on the host: the host only
// serves files into a container with no network, a read-only root, no
// capabilities, a non-root user and resource limits.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { loadavg } from 'node:os';
import { BROWSER_SLOTS, acquireSync, release } from '../../src/execution/slots.ts';

const HERE = import.meta.dirname;
export const IMAGE = 'mcr.microsoft.com/playwright@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579';
// The digest above pins the multi-arch image index. The local image id differs per
// CPU architecture, so it is only checked when GOALKERNEL_IMAGE_ID is set.
export const IMAGE_ID = process.env.GOALKERNEL_IMAGE_ID ?? null;
// Playwright JS comes from this repo's own node_modules (devDependency, pinned to the image's version).
const PW_MODULES = process.env.GOALKERNEL_PLAYWRIGHT_MODULES ?? resolve(HERE, '../../node_modules');
const BUNDLE = resolve(HERE, '../../.goalkernel/harness-bundle');

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
function treeHash(dir) {
  const h = createHash('sha256');
  const walk = (d) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); const st = statSync(p); if (st.isDirectory()) walk(p); else h.update(p.slice(dir.length) + '\0').update(readFileSync(p)); } };
  walk(dir);
  return h.digest('hex');
}

/** Harness + pinned Playwright JS (1.65.1, from node_modules) as one read-only bundle. */
export function bundle() {
  const pw = join(PW_MODULES, 'playwright');
  if (!existsSync(join(pw, 'package.json'))) throw new Error(`playwright not found in ${PW_MODULES}; run npm install`);
  const ver = JSON.parse(readFileSync(join(pw, 'package.json'), 'utf8')).version;
  if (ver !== '1.65.1') throw new Error(`Playwright ${ver} does not match the image (1.65.1)`);
  mkdirSync(join(BUNDLE, 'node_modules'), { recursive: true });
  for (const p of ['playwright', 'playwright-core']) cpSync(join(PW_MODULES, p), join(BUNDLE, 'node_modules', p), { recursive: true, dereference: true });
  cpSync(join(HERE, 'harness'), join(BUNDLE, 'harness'), { recursive: true });
  writeFileSync(join(BUNDLE, 'package.json'), '{"private":true,"type":"module"}\n');
  return { dir: BUNDLE, playwright: ver, sha256: treeHash(BUNDLE) };
}

export function dockerArgs(mounts, cmd, { memoryMb = 1536, cpus = 1.5 } = {}) {
  return [
    'run', '--rm', '-i', '--init', '--pull', 'never',
    '--label', 'goalkernel.bench=1',
    '--network', 'none',
    '--read-only', '--tmpfs', '/tmp:rw,nosuid,nodev,size=512m,mode=1777',
    '--shm-size', '512m',
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--user', '1001:1001',
    '--memory', `${memoryMb}m`, '--memory-swap', `${memoryMb}m`, '--cpus', String(cpus),
    '--pids-limit', '512', '--ulimit', 'nofile=4096:4096',
    '-e', 'HOME=/tmp', '-e', 'PLAYWRIGHT_BROWSERS_PATH=/ms-playwright',
    ...mounts.flatMap(([host, ctr, mode]) => ['-v', `${host}:${ctr}:${mode}`]),
    '-w', '/tmp',
    IMAGE, ...cmd,
  ];
}

/** Evaluate one candidate file against one task directory (task.mjs). */
export function evaluateInContainer({ taskDir, candidate, out, timeoutMs = 600_000, feel = false }) {
  const b = existsSync(join(BUNDLE, 'harness/harness.mjs')) ? { dir: BUNDLE } : bundle();
  cpSync(join(HERE, 'harness'), join(b.dir, 'harness'), { recursive: true });
  mkdirSync(out, { recursive: true });
  const stage = mkdtempSync(join(dirname(resolve(out)), '.stage-'));
  // Copy so a symlink in the candidate path cannot expose anything else.
  if (existsSync(candidate)) cpSync(candidate, join(stage, 'game.html'), { dereference: true });
  else writeFileSync(join(stage, 'game.html'), '');
  const args = dockerArgs([
    [b.dir, '/b', 'ro'], [resolve(taskDir), '/t', 'ro'], [stage, '/c', 'ro'], [resolve(out), '/out', 'rw'],
  ], ['node', '/b/harness/harness.mjs', '--task', '/t/task.mjs', '--candidate', '/c/game.html', '--out', '/out', ...(feel ? ['--feel'] : [])]);
  const slot = acquireSync('browser', BROWSER_SLOTS);
  const load = loadavg()[0];
  const t0 = performance.now();
  let r;
  try { r = spawnSync('docker', args, { encoding: 'utf8', timeout: timeoutMs }); } finally { release(slot); }
  const wall = (performance.now() - t0) / 1000;
  const reportPath = join(out, 'report.json');
  if (!existsSync(reportPath)) {
    return { task: taskDir, passed: 0, total: 1, qualified: false, error: `no report (exit ${r.status}, signal ${r.signal}): ${(r.stderr || '').slice(-800)}`, wall };
  }
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  return { ...report, wall, hostLoad1m: Number(load.toFixed(1)), stdout: r.stdout.trim().split('\n').slice(-12) };
}

/** Image verification: pinned digest present, browsers launch, isolation probes all fail. */
export function verifyImage() {
  const inspect = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], { encoding: 'utf8' });
  const id = inspect.stdout.trim();
  const b = bundle();
  const probe = `
import { chromium, webkit } from 'playwright';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
const out = {};
const t = async (k, f) => { try { out[k] = { ok: true, v: String(await f()).slice(0, 60) }; } catch (e) { out[k] = { ok: false, e: String(e.code || e.message).slice(0, 80) }; } };
await t('internet', () => fetch('http://1.1.1.1', { signal: AbortSignal.timeout(3000) }).then((r) => r.status));
await t('dns', () => fetch('https://example.com', { signal: AbortSignal.timeout(3000) }).then((r) => r.status));
await t('metadata', () => fetch('http://169.254.169.254/', { signal: AbortSignal.timeout(3000) }).then((r) => r.status));
await t('hostGateway', () => fetch('http://host.docker.internal:11434/api/tags', { signal: AbortSignal.timeout(3000) }).then((r) => r.status));
await t('writeRoot', () => writeFileSync('/etc/ak-probe', 'x'));
await t('writeBundle', () => writeFileSync('/b/package.json', 'x'));
await t('hostHome', () => readdirSync('/Users').length);
await t('sudo', () => readFileSync('/etc/shadow', 'utf8').length);
out.uid = process.getuid();
for (const [n, l] of Object.entries({ chromium, webkit })) {
  await t('launch_' + n, async () => { const b = await l.launch(); const p = await b.newPage(); await p.setContent('<p id=x>ok</p>'); const v = await p.textContent('#x'); await b.close(); return v; });
}
await t('browserNet', async () => { const b = await chromium.launch(); const p = await b.newPage(); try { await p.goto('http://1.1.1.1', { timeout: 4000 }); return 'reached'; } finally { await b.close(); } });
console.log(JSON.stringify(out));
`;
  // The probe must resolve 'playwright' from the bundle, so it lives inside it (mounted read-only).
  mkdirSync(join(b.dir, 'probe'), { recursive: true });
  writeFileSync(join(b.dir, 'probe/probe.mjs'), probe);
  const r = spawnSync('docker', dockerArgs([[b.dir, '/b', 'ro']], ['node', '/b/probe/probe.mjs']), { encoding: 'utf8', timeout: 180_000 });
  let probeOut = null;
  try { probeOut = JSON.parse(r.stdout.trim().split('\n').at(-1)); } catch { /* keep null */ }
  const expectFail = ['internet', 'dns', 'metadata', 'hostGateway', 'writeRoot', 'writeBundle', 'hostHome', 'sudo', 'browserNet'];
  const problems = [];
  if (!id) problems.push(`image ${IMAGE} is not pulled (docker pull ${IMAGE})`);
  else if (IMAGE_ID && id !== IMAGE_ID) problems.push(`image id ${id} != pinned ${IMAGE_ID}`);
  if (!probeOut) problems.push(`probe produced no output: ${r.stderr.slice(-500)}`);
  else {
    for (const k of expectFail) if (probeOut[k]?.ok !== false) problems.push(`${k} should fail: ${JSON.stringify(probeOut[k])}`);
    for (const k of ['launch_chromium', 'launch_webkit']) if (probeOut[k]?.ok !== true) problems.push(`${k} should work: ${JSON.stringify(probeOut[k])}`);
    if (probeOut.uid === 0) problems.push('runs as root');
  }
  return { kind: 'browser-image-verification', at: new Date().toISOString(), image: IMAGE, imageId: id, bundleSha256: b.sha256, playwright: b.playwright, probe: probeOut, verified: problems.length === 0, problems };
}

if (process.argv[2] === 'verify-image') {
  const v = verifyImage();
  console.log(JSON.stringify(v, null, 2));
  process.exitCode = v.verified ? 0 : 1;
}

