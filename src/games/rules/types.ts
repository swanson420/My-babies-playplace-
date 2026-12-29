/**
 * Contract for every game in src/games/rules/.
 * Rules files must stay pure: no database, no clock, no Math.random.
 */
export interface GameRules<State, Move, View> {
  kind: string;
  minSeats: number;
  maxSeats: number;
  init(seed: number, seats: number): State;
  turn(state: State): number | null;
  legalMoves(state: State, seat: number): Move[];
  apply(state: State, seat: number, move: Move): State;
  viewFor(state: State, seat: number): View;
  result(state: State): { winners: number[] } | null;
  botMove(view: View, moves: Move[], level: 'easy' | 'medium', seed: number): Move;
}

/** Deterministic PRNG (mulberry32) so rules never touch Math.random. */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
