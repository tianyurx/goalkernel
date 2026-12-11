# 2026-12-11 — local model call lost after 300 s ("fetch failed")

**Where:** g0-dev-v1, lantern-haul seed 1 (G0 builder, qwen3.5-35b-a3b, local).
**Symptom:** root agent failed with `UNAVAILABLE: provider error (fetch failed)`
after ~300 s; 0 model calls recorded; candidate missing; scored 0/1.
**Host state:** load average 109–280 from other threads (video encoding,
search jobs), so the local model's first token took more than 5 minutes.
**Cause:** Node's built-in `fetch` (undici) aborts a request that has not
received response headers within 300 s (`headersTimeout`), independent of the
gateway's own 20-minute limit. Ollama's non-streaming `/api/chat` sends headers
only when generation finishes.
**Fix:** `src/model/ollama.ts` now posts with `node:http`, governed only by the
gateway's timeout and the agent's abort signal. Smoke-tested.
**Scoring rule:** a run that fails on a provider transport error before any
model output is an infrastructure failure, not a system outcome. It is kept in
results.jsonl (with its error) and re-run once for every system alike; reports
show both the count of infrastructure failures and the re-run result.
