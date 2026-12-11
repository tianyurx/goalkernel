// Tiny original grid game used as the M2 workspace fixture.
export function createGame(size = 4) {
  return { size, score: 0, cells: Array(size * size).fill(0) };
}
export function tap(game, index) {
  if (index < 0 || index >= game.cells.length) return game;
  game.cells[index] ^= 1;
  game.score += 1;
  return game;
}
