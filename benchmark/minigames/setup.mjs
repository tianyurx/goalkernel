#!/usr/bin/env node
// One-time setup for the mini-game benchmark:
//   1. pull the pinned Playwright browser image and the tool sandbox image;
//   2. bundle the harness with the pinned Playwright JS;
//   3. verify the browser container: browsers launch, and every isolation
//      probe (internet, DNS, cloud metadata, host gateway, writable root,
//      writable bundle, host home, /etc/shadow, browser network) fails.
// Candidate games (model output) only ever run inside that container.
//   npm run bench:setup
import { spawnSync } from 'node:child_process';
import { IMAGE, verifyImage } from './container.mjs';

const SANDBOX_IMAGE = 'node:22-bookworm-slim';
const docker = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' });
if (docker.status !== 0) {
  console.error('Docker is not running. Start Docker Desktop (or dockerd) and retry.');
  process.exit(1);
}
for (const img of [IMAGE, SANDBOX_IMAGE]) {
  console.log(`pulling ${img} ...`);
  const r = spawnSync('docker', ['pull', img], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log('verifying the browser container ...');
const v = verifyImage();
for (const [k, o] of Object.entries(v.probe ?? {})) if (typeof o === 'object') console.log(`  ${k.padEnd(16)} ${o.ok ? 'ok    ' : 'denied'} ${o.ok ? o.v : o.e}`);
if (!v.verified) {
  console.error('NOT VERIFIED:\n  ' + v.problems.join('\n  '));
  process.exit(1);
}
console.log(`verified: ${v.image}\nplaywright ${v.playwright}, bundle ${v.bundleSha256.slice(0, 12)}`);
