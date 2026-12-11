// Negative control for the gameplay probe: every level is "tap the one button three times".
export default {
  id: 'feel-trivial', family: 'control', difficulty: 0, storageKey: 'feel-trivial', title: 'Trivial',
  initial: { level: 1, taps: 0, status: 'playing' },
  solution: [['#b', '#b', '#b'], ['#b', '#b', '#b'], ['#b', '#b', '#b']],
  skipCommon: true,
  cases: [],
};
