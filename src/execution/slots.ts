// Host-wide counting semaphore for heavy isolated work (browser containers).
// Slots are directories created atomically under .goalkernel/locks/<name>-<i>;
// a slot whose owner pid is gone is reclaimed.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const LOCKS = resolve(import.meta.dirname, "../../.goalkernel/locks");

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
}

export function tryAcquire(name: string, slots: number): string | null {
  mkdirSync(LOCKS, { recursive: true });
  for (let i = 0; i < slots; i++) {
    const dir = join(LOCKS, `${name}-${i}`);
    try {
      mkdirSync(dir);
      writeFileSync(join(dir, "pid"), String(process.pid));
      return dir;
    } catch {
      try {
        const pid = Number(readFileSync(join(dir, "pid"), "utf8"));
        if (pid && !alive(pid)) rmSync(dir, { recursive: true, force: true });
      } catch { /* being created or released; try later */ }
    }
  }
  return null;
}

export function release(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export async function acquire(name: string, slots: number, signal?: AbortSignal): Promise<string> {
  for (;;) {
    const d = tryAcquire(name, slots);
    if (d) return d;
    if (signal?.aborted) throw new Error("aborted while waiting for a slot");
    await new Promise((r) => setTimeout(r, 250));
  }
}

export function acquireSync(name: string, slots: number): string {
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    const d = tryAcquire(name, slots);
    if (d) return d;
    Atomics.wait(nap, 0, 0, 250);
  }
}

export const BROWSER_SLOTS = Number(process.env.GOALKERNEL_BROWSER_SLOTS ?? 2);
