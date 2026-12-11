import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateInContainer } from '../container.mjs';
const d = join(dirname(fileURLToPath(import.meta.url)), 'trivial');
const r = evaluateInContainer({ taskDir: d, candidate: join(d, 'game.html'), out: join(d, '..', '..', '..', '..', '.goalkernel', 'feel-selftest', 'trivial'), feel: true });
console.log(JSON.stringify({ passed: r.passed, total: r.total, S: r.feel?.sound?.S, gameplay: r.feel?.gameplay, err: r.error }));
