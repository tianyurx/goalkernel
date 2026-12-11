// Schema for §10. Status tables drive scheduling; ledger_entries and events are
// append-only (enforced by triggers). Account balances are guarded by CHECK
// constraints so a buggy write path still cannot produce a negative balance.

const STATUS = "'runnable','running','waiting','cancelling','succeeded','failed','cancelled'";

export const MIGRATIONS: string[] = [
  `
  CREATE TABLE runs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    objective TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active','settling','completed')),
    root_agent_id TEXT,
    config_json TEXT NOT NULL,
    policy_version TEXT NOT NULL,
    budget INTEGER NOT NULL CHECK (budget >= 0),
    deadline_at INTEGER NOT NULL,
    model_turns INTEGER NOT NULL DEFAULT 0,
    spend_halted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    finished_at INTEGER
  );

  CREATE TABLE grants (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    parent_grant_id TEXT REFERENCES grants(id),
    grant_json TEXT NOT NULL,
    policy_version TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE agents (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    parent_id TEXT REFERENCES agents(id),
    objective TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN (${STATUS})),
    desired_terminal TEXT CHECK (desired_terminal IS NULL OR desired_terminal IN ('succeeded','failed','cancelled')),
    terminal_reason TEXT,
    depth INTEGER NOT NULL CHECK (depth >= 0),
    grant_id TEXT NOT NULL REFERENCES grants(id),
    account_id TEXT NOT NULL UNIQUE,
    context_id TEXT NOT NULL,
    mailbox_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    effort TEXT NOT NULL,
    max_output_tokens INTEGER NOT NULL,
    state_version INTEGER NOT NULL DEFAULT 0,
    fence INTEGER NOT NULL DEFAULT 0,
    lease_fence INTEGER,
    turn_seq INTEGER NOT NULL DEFAULT 0,
    no_progress INTEGER NOT NULL DEFAULT 0,
    model_switches INTEGER NOT NULL DEFAULT 0,
    mail_seq INTEGER NOT NULL DEFAULT 0,
    mail_cursor INTEGER NOT NULL DEFAULT 0,
    exit_summary TEXT,
    exit_artifacts TEXT,
    last_scheduled_at INTEGER NOT NULL DEFAULT 0,
    created_seq INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    terminal_at INTEGER
  );
  CREATE INDEX agents_run_status ON agents(run_id, status);
  CREATE INDEX agents_parent ON agents(parent_id);

  CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    agent_id TEXT NOT NULL UNIQUE,
    parent_account_id TEXT REFERENCES accounts(id),
    funded INTEGER NOT NULL DEFAULT 0 CHECK (funded >= 0),
    spent INTEGER NOT NULL DEFAULT 0 CHECK (spent >= 0),
    reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
    open_child_funding INTEGER NOT NULL DEFAULT 0 CHECK (open_child_funding >= 0),
    closed_child_spend INTEGER NOT NULL DEFAULT 0 CHECK (closed_child_spend >= 0),
    closed INTEGER NOT NULL DEFAULT 0 CHECK (closed IN (0,1)),
    closed_at INTEGER,
    CHECK (funded - spent - reserved - open_child_funding - closed_child_spend >= 0)
  );

  CREATE TABLE ledger_entries (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL REFERENCES runs(id),
    account_id TEXT NOT NULL REFERENCES accounts(id),
    kind TEXT NOT NULL CHECK (kind IN ('fund','allocate_out','allocate_in','reserve','settle','release','close_child','closed_into_parent','overrun')),
    amount INTEGER NOT NULL CHECK (amount >= 0),
    ref TEXT NOT NULL,
    counterparty_account_id TEXT,
    detail_json TEXT,
    at INTEGER NOT NULL,
    UNIQUE (account_id, kind, ref)
  );

  CREATE TABLE reservations (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    account_id TEXT NOT NULL REFERENCES accounts(id),
    agent_id TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK (amount >= 0),
    state TEXT NOT NULL CHECK (state IN ('held','settled','released')),
    charged INTEGER,
    price_version TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    settled_at INTEGER
  );
  CREATE INDEX reservations_account_state ON reservations(account_id, state);

  CREATE TABLE operation_intents (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    agent_id TEXT NOT NULL REFERENCES agents(id),
    kind TEXT NOT NULL CHECK (kind IN ('model_turn')),
    fence INTEGER NOT NULL,
    turn_seq INTEGER NOT NULL,
    reservation_id TEXT NOT NULL UNIQUE REFERENCES reservations(id),
    state TEXT NOT NULL CHECK (state IN ('reserved','may_have_started','completed','not_sent','uncertain','reconciled')),
    model_id TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    detail_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX intents_state ON operation_intents(run_id, state);

  CREATE TABLE model_turns (
    attempt_id TEXT PRIMARY KEY REFERENCES operation_intents(id),
    agent_id TEXT NOT NULL REFERENCES agents(id),
    turn_seq INTEGER NOT NULL,
    model_id TEXT NOT NULL,
    effort TEXT NOT NULL,
    stop TEXT NOT NULL,
    visible_text TEXT NOT NULL,
    tool_calls_json TEXT NOT NULL,
    usage_json TEXT,
    charge INTEGER NOT NULL,
    committed INTEGER NOT NULL CHECK (committed IN (0,1)),
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX model_turns_committed ON model_turns(agent_id, turn_seq) WHERE committed = 1;

  CREATE TABLE syscalls (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    agent_id TEXT NOT NULL REFERENCES agents(id),
    turn_seq INTEGER NOT NULL,
    tool_index INTEGER NOT NULL,
    call_id TEXT NOT NULL,
    name TEXT NOT NULL,
    args_json TEXT NOT NULL,
    args_hash TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending','waiting','done')),
    result_json TEXT,
    created_at INTEGER NOT NULL,
    done_at INTEGER,
    UNIQUE (run_id, agent_id, turn_seq, tool_index)
  );
  CREATE INDEX syscalls_agent_state ON syscalls(agent_id, state);

  CREATE TABLE context_entries (
    agent_id TEXT NOT NULL REFERENCES agents(id),
    seq INTEGER NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('system','user','assistant','tool')),
    body_json TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (agent_id, seq)
  );

  CREATE TABLE mailbox (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    to_agent_id TEXT NOT NULL REFERENCES agents(id),
    seq INTEGER NOT NULL,
    from_agent_id TEXT REFERENCES agents(id),
    kind TEXT NOT NULL CHECK (kind IN ('mail','exit')),
    body TEXT NOT NULL,
    artifacts_json TEXT NOT NULL,
    idempotency_key TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    UNIQUE (to_agent_id, seq)
  );

  CREATE TABLE waits (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    agent_id TEXT NOT NULL REFERENCES agents(id),
    syscall_id TEXT NOT NULL UNIQUE REFERENCES syscalls(id),
    condition_json TEXT NOT NULL,
    deadline_at INTEGER NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending','done','cancelled')),
    result_json TEXT,
    created_at INTEGER NOT NULL,
    done_at INTEGER
  );
  CREATE INDEX waits_pending ON waits(run_id, state, deadline_at);

  CREATE TABLE blobs (
    digest TEXT PRIMARY KEY,
    size INTEGER NOT NULL,
    bytes BLOB NOT NULL
  );

  CREATE TABLE artifacts (
    id TEXT PRIMARY KEY,
    run_id TEXT NOT NULL REFERENCES runs(id),
    digest TEXT NOT NULL REFERENCES blobs(digest),
    name TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_by TEXT NOT NULL REFERENCES agents(id),
    created_at INTEGER NOT NULL
  );

  CREATE TABLE artifact_access (
    artifact_id TEXT NOT NULL REFERENCES artifacts(id),
    agent_id TEXT NOT NULL REFERENCES agents(id),
    granted_by TEXT NOT NULL,
    PRIMARY KEY (artifact_id, agent_id)
  );

  CREATE TABLE events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id TEXT NOT NULL,
    agent_id TEXT,
    kind TEXT NOT NULL,
    cause_id TEXT,
    data_json TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE INDEX events_run ON events(run_id, seq);

  CREATE TRIGGER events_append_only_u BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
  CREATE TRIGGER events_append_only_d BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT, 'events are append-only'); END;
  CREATE TRIGGER ledger_append_only_u BEFORE UPDATE ON ledger_entries BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
  CREATE TRIGGER ledger_append_only_d BEFORE DELETE ON ledger_entries BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
  `,
  `
  ALTER TABLE agents ADD COLUMN status_changed_at INTEGER NOT NULL DEFAULT 0;
  UPDATE agents SET status_changed_at = created_at;
  CREATE TRIGGER agents_status_changed AFTER UPDATE OF status ON agents
    WHEN NEW.status != OLD.status
    BEGIN UPDATE agents SET status_changed_at = CAST(unixepoch('subsec') * 1000 AS INTEGER) WHERE id = NEW.id; END;
  CREATE INDEX events_kind ON events(run_id, kind, seq);
  ALTER TABLE operation_intents ADD COLUMN effort TEXT;
  `,
  `
  CREATE TABLE workspace_bases (
    agent_id TEXT NOT NULL REFERENCES agents(id),
    scope_id TEXT NOT NULL,
    run_id TEXT NOT NULL REFERENCES runs(id),
    dir TEXT NOT NULL,
    access TEXT NOT NULL CHECK (access IN ('read','write')),
    base_manifest_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (agent_id, scope_id)
  );
  CREATE TABLE tool_intents (
    syscall_id TEXT PRIMARY KEY REFERENCES syscalls(id),
    run_id TEXT NOT NULL REFERENCES runs(id),
    agent_id TEXT NOT NULL REFERENCES agents(id),
    tool_id TEXT NOT NULL,
    worker TEXT,
    state TEXT NOT NULL CHECK (state IN ('started','done','unknown')),
    started_at INTEGER NOT NULL,
    finished_at INTEGER
  );
  ALTER TABLE runs ADD COLUMN driver_id TEXT;
  ALTER TABLE runs ADD COLUMN driver_heartbeat_at INTEGER;
  `,
  `
  CREATE TABLE authorities (
    key_id TEXT PRIMARY KEY,
    role TEXT NOT NULL CHECK (role IN ('goal','evaluator')),
    public_key_pem TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    revoked_at INTEGER
  );
  CREATE TABLE goals (
    id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL CHECK (revision >= 0),
    status TEXT NOT NULL CHECK (status IN ('draft','active','paused','completed','stopped','expired','blocked')),
    status_reason TEXT,
    contract_json TEXT NOT NULL,
    budget INTEGER NOT NULL CHECK (budget >= 0),
    deadline_at INTEGER NOT NULL,
    authorization_ref TEXT,
    authorization_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE goal_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    goal_id TEXT NOT NULL REFERENCES goals(id),
    revision INTEGER NOT NULL,
    kind TEXT NOT NULL,
    data_json TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE TRIGGER goal_events_ro_u BEFORE UPDATE ON goal_events BEGIN SELECT RAISE(ABORT, 'goal events are append-only'); END;
  CREATE TRIGGER goal_events_ro_d BEFORE DELETE ON goal_events BEGIN SELECT RAISE(ABORT, 'goal events are append-only'); END;
  CREATE TABLE goal_revisions (
    goal_id TEXT NOT NULL REFERENCES goals(id),
    revision INTEGER NOT NULL,
    contract_json TEXT NOT NULL,
    budget INTEGER NOT NULL,
    deadline_at INTEGER NOT NULL,
    authorization_ref TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (goal_id, revision)
  );
  CREATE TABLE goal_evaluations (
    id TEXT PRIMARY KEY,
    goal_id TEXT NOT NULL REFERENCES goals(id),
    revision INTEGER NOT NULL,
    evaluator TEXT NOT NULL,
    trusted INTEGER NOT NULL CHECK (trusted IN (0,1)),
    passed INTEGER NOT NULL CHECK (passed IN (0,1)),
    verdict_json TEXT NOT NULL,
    document_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX goal_revisions_auth ON goal_revisions(authorization_ref) WHERE authorization_ref IS NOT NULL;
  CREATE TRIGGER goal_revisions_ro_u BEFORE UPDATE ON goal_revisions BEGIN SELECT RAISE(ABORT, 'goal revisions are append-only'); END;
  CREATE TRIGGER goal_revisions_ro_d BEFORE DELETE ON goal_revisions BEGIN SELECT RAISE(ABORT, 'goal revisions are append-only'); END;
  CREATE TRIGGER goal_evals_ro_u BEFORE UPDATE ON goal_evaluations BEGIN SELECT RAISE(ABORT, 'evaluations are append-only'); END;
  CREATE TRIGGER goal_evals_ro_d BEFORE DELETE ON goal_evaluations BEGIN SELECT RAISE(ABORT, 'evaluations are append-only'); END;
  ALTER TABLE runs ADD COLUMN goal_id TEXT REFERENCES goals(id);
  ALTER TABLE runs ADD COLUMN goal_revision INTEGER;
  ALTER TABLE runs ADD COLUMN paused INTEGER NOT NULL DEFAULT 0;
  `,
];
