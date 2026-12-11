import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { MIGRATIONS } from "./migrations.ts";

export type Row = Record<string, SQLInputValue>;
type Param = SQLInputValue;

/**
 * The single authoritative write path (§1 deployment assumption). All state
 * changes go through `tx`, which uses BEGIN IMMEDIATE so concurrent processes
 * serialise on the write lock instead of failing mid-transaction. Transactions
 * are synchronous by construction: no network or awaits inside (§6.2).
 */
export class Store {
  readonly db: DatabaseSync;
  readonly path: string;
  private depth = 0;

  constructor(path: string) {
    this.path = path;
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA busy_timeout = 10000");
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA synchronous = FULL");
    this.db.exec("PRAGMA foreign_keys = ON");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
    this.tx(() => {
      const row = this.get<{ version: number }>("SELECT version FROM schema_version");
      let v = row?.version ?? 0;
      if (!row) this.run("INSERT INTO schema_version (version) VALUES (0)");
      while (v < MIGRATIONS.length) {
        this.db.exec(MIGRATIONS[v]!);
        v++;
        this.run("UPDATE schema_version SET version = ?", v);
      }
    });
  }

  tx<T>(fn: () => T): T {
    if (this.depth > 0) {
      this.depth++;
      try {
        return fn();
      } finally {
        this.depth--;
      }
    }
    this.db.exec("BEGIN IMMEDIATE");
    this.depth = 1;
    try {
      const out = fn();
      if (out && typeof (out as { then?: unknown }).then === "function") {
        throw new Error("transactions must be synchronous");
      }
      this.db.exec("COMMIT");
      return out;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    } finally {
      this.depth = 0;
    }
  }

  get inTx(): boolean {
    return this.depth > 0;
  }

  get<T>(sql: string, ...params: Param[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  all<T>(sql: string, ...params: Param[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  run(sql: string, ...params: Param[]): { changes: number } {
    const r = this.db.prepare(sql).run(...params);
    return { changes: Number(r.changes) };
  }

  close(): void {
    this.db.close();
  }
}

export function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
}

export function event(
  s: Store,
  runId: string,
  agentId: string | null,
  kind: string,
  data: Record<string, unknown>,
  causeId: string | null = null,
  at = Date.now(),
): void {
  s.run(
    "INSERT INTO events (run_id, agent_id, kind, cause_id, data_json, at) VALUES (?,?,?,?,?,?)",
    runId, agentId, kind, causeId, JSON.stringify(data), at,
  );
}

let savepointSeq = 0;
/** Run `fn` inside a SAVEPOINT so a failed syscall rolls back only its own partial writes. */
export function savepoint<T>(s: Store, fn: () => T): T {
  const name = `sp_${++savepointSeq}`;
  s.db.exec(`SAVEPOINT ${name}`);
  try {
    const out = fn();
    s.db.exec(`RELEASE ${name}`);
    return out;
  } catch (e) {
    s.db.exec(`ROLLBACK TO ${name}`);
    s.db.exec(`RELEASE ${name}`);
    throw e;
  }
}
