// Composite quality, rubric quality-v0 (DRAFT, not an authorised acceptance standard).
// Functional pass rate is one input of three; it is never reported as "quality" alone.
//   F (functional, 0–100)  = passed cases / total cases of the harness report
//   V (visual, 0–100)      = independent visual judge (judge-visual.mjs), null if no screenshots
//   P (playability, 0–100) = 50 completable (every level won by the reference line on both engines)
//                          + 30 robust (seeded random play without errors on both engines)
//                          + 20 responsive (share of random taps that changed the game state, capped at 0.25 → full)
//   Q = 0.4·F + 0.3·V + 0.3·P   (V missing → Q is null, never imputed)
// Human playtest is separate: a sample of games per system is queued for the operator and reported next to Q.
export const QUALITY_RUBRIC = 'quality-v0-draft';

export function playability(report) {
  const rows = report.results ?? [];
  const by = (prefix) => rows.filter((r) => r.description.startsWith(prefix));
  const allOk = (xs) => xs.length > 0 && xs.every((r) => r.ok);
  const completable = allOk(by('common: every level is solvable'));
  const robustRows = by('robustness:');
  const robust = allOk(robustRows);
  const taps = robustRows.reduce((a, r) => a + (r.taps ?? 0), 0);
  const changes = robustRows.reduce((a, r) => a + (r.changes ?? 0), 0);
  const responsiveness = taps ? changes / taps : 0;
  const P = (completable ? 50 : 0) + (robust ? 30 : 0) + Math.round(20 * Math.min(1, responsiveness / 0.25));
  return { completable, robust, responsiveness: Number(responsiveness.toFixed(3)), P };
}

export function quality(report, visual) {
  const F = report.total ? Math.round((100 * report.passed) / report.total) : 0;
  const p = playability(report);
  const V = visual?.score ?? null;
  const Q = V === null ? null : Math.round(0.4 * F + 0.3 * V + 0.3 * p.P);
  return { rubric: QUALITY_RUBRIC, F, V, P: p.P, Q, playability: p, qualified: !!report.qualified };
}

// quality-v1 (DRAFT, 2026-12-11: fun, visuals and sound all matter). Adds automatic
// sound S and gameplay G (harness/feel.mjs) and a model review J (judge-feel.mjs). Weights
// are a starting point to be recalibrated against the owner's playtest ratings (option C).
//   Q1 = 0.20·F + 0.10·P + 0.20·G + 0.15·S + 0.15·V + 0.20·J   (V or J missing → Q1 null)
export const QUALITY_V1 = 'quality-v1-draft';
export function qualityV1(report, visual, feelJudge) {
  const base = quality(report, visual);
  const S = report.feel?.sound?.S ?? 0;
  const G = report.feel?.gameplay?.G ?? 0;
  const J = feelJudge?.score ?? null;
  const Q1 = base.V === null || J === null ? null : Math.round(0.2 * base.F + 0.1 * base.P + 0.2 * G + 0.15 * S + 0.15 * base.V + 0.2 * J);
  return { ...base, rubricV1: QUALITY_V1, S, G, J, Q1 };
}
