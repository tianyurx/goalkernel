# Security policy

GoalKernel runs model-written code, so isolation bugs matter.

**In scope:** sandbox escapes; network access from containers that should have none; reading host files or credentials; bypassing grants, budget caps or goal authorisation; ledger corruption; ways for a builder to read verifiers or hidden tasks.

**Please report privately.** Use GitHub's "Report a vulnerability" (Security → Advisories) on this repository, not a public issue. We aim to acknowledge within 7 days.

**Hardening facts you can verify:** `npm run bench:setup` and `npm run test:sandbox` probe the container for internet, DNS, cloud metadata, the host gateway, a writable root, host home and root files, and browser network access. All of these must fail.
