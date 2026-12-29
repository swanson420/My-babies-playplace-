import { createRng } from './types.js';
import type { GameRules } from './types.js';

export const CHECKERS_SIZE = 8;
export const NO_PROGRESS_LIMIT = 80;

export type Square = [number, number];

export interface CheckersMove {
  path: Square[];
}

export interface CheckersState {
  /** Flat 8x8 board: 0 empty, 1 seat0 man, 2 seat0 king, -1 seat1 man, -2 seat1 king. */
  cells: number[];
  turn: number | null;
  winners: number[] | null;
  noProgress: number;
  lastPath: Square[] | null;
}

export interface CheckersView {
  size: number;
  board: number[][];
  turn: number | null;
  winners: number[] | null;
  noProgress: number;
  lastPath: Square[] | null;
}

function idx(r: number, c: number): number {
  return r * CHECKERS_SIZE + c;
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < CHECKERS_SIZE && c >= 0 && c < CHECKERS_SIZE;
}

function isDark(r: number, c: number): boolean {
  return (r + c) % 2 === 1;
}

function owns(piece: number, seat: number): boolean {
  return seat === 0 ? piece > 0 : piece < 0;
}

function isEnemy(piece: number, seat: number): boolean {
  return seat === 0 ? piece < 0 : piece > 0;
}

function isKing(piece: number): boolean {
  return piece === 2 || piece === -2;
}

function promoteRow(seat: number): number {
  return seat === 0 ? 0 : CHECKERS_SIZE - 1;
}

function dirsFor(piece: number, seat: number): ReadonlyArray<[number, number]> {
  if (isKing(piece)) {
    return [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ];
  }
  const dr = seat === 0 ? -1 : 1;
  return [
    [dr, -1],
    [dr, 1],
  ];
}

function collectJumpsFrom(
  cells: number[],
  r: number,
  c: number,
  piece: number,
  seat: number,
  path: Square[],
  out: CheckersMove[]
): void {
  const kingRow = promoteRow(seat);
  let foundMore = false;

  for (const [dr, dc] of dirsFor(piece, seat)) {
    const mr = r + dr;
    const mc = c + dc;
    const lr = r + dr * 2;
    const lc = c + dc * 2;
    if (!inBounds(lr, lc)) continue;
    const midIdx = idx(mr, mc);
    const landIdx = idx(lr, lc);
    if (!isEnemy(cells[midIdx], seat) || cells[landIdx] !== 0) continue;

    foundMore = true;
    const captured = cells[midIdx];
    const fromIdx = idx(r, c);
    cells[fromIdx] = 0;
    cells[midIdx] = 0;

    // Reaching the far side makes a king and ends the move immediately.
    const becameKing = !isKing(piece) && lr === kingRow;
    const nextPiece = becameKing ? (seat === 0 ? 2 : -2) : piece;
    cells[landIdx] = nextPiece;
    path.push([lr, lc]);

    if (becameKing) {
      out.push({ path: path.map(([pr, pc]) => [pr, pc]) });
    } else {
      collectJumpsFrom(cells, lr, lc, nextPiece, seat, path, out);
    }

    path.pop();
    cells[landIdx] = 0;
    cells[midIdx] = captured;
    cells[fromIdx] = piece;
  }

  if (!foundMore && path.length > 1) {
    out.push({ path: path.map(([pr, pc]) => [pr, pc]) });
  }
}

function generateMovesForCells(cells: number[], seat: number): { moves: CheckersMove[]; hasJump: boolean } {
  const jumps: CheckersMove[] = [];
  const work = cells.slice();

  for (let r = 0; r < CHECKERS_SIZE; r++) {
    for (let c = 0; c < CHECKERS_SIZE; c++) {
      const piece = work[idx(r, c)];
      if (!owns(piece, seat)) continue;
      collectJumpsFrom(work, r, c, piece, seat, [[r, c]], jumps);
    }
  }

  if (jumps.length > 0) {
    return { moves: jumps, hasJump: true };
  }

  const steps: CheckersMove[] = [];
  for (let r = 0; r < CHECKERS_SIZE; r++) {
    for (let c = 0; c < CHECKERS_SIZE; c++) {
      const piece = cells[idx(r, c)];
      if (!owns(piece, seat)) continue;
      for (const [dr, dc] of dirsFor(piece, seat)) {
        const nr = r + dr;
        const nc = c + dc;
        if (!inBounds(nr, nc) || cells[idx(nr, nc)] !== 0) continue;
        steps.push({
          path: [
            [r, c],
            [nr, nc],
          ],
        });
      }
    }
  }

  return { moves: steps, hasJump: false };
}

function applyPathUnchecked(
  cells: number[],
  seat: number,
  path: Square[]
): { cells: number[]; wasJump: boolean; promoted: boolean } {
  const next = cells.slice();
  const [sr, sc] = path[0];
  let piece = next[idx(sr, sc)];
  next[idx(sr, sc)] = 0;

  let wasJump = false;
  let promoted = false;
  const kingRow = promoteRow(seat);

  for (let i = 1; i < path.length; i++) {
    const [r0, c0] = path[i - 1];
    const [r1, c1] = path[i];
    if (Math.abs(r1 - r0) === 2) {
      wasJump = true;
      next[idx((r0 + r1) / 2, (c0 + c1) / 2)] = 0;
    }
    if (!isKing(piece) && r1 === kingRow) {
      piece = seat === 0 ? 2 : -2;
      promoted = true;
    }
  }

  const [er, ec] = path[path.length - 1];
  next[idx(er, ec)] = piece;
  return { cells: next, wasJump, promoted };
}

function pathsEqual(a: Square[], b: Square[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
  }
  return true;
}

function isValidMoveShape(move: unknown): move is CheckersMove {
  if (move === null || typeof move !== 'object' || Array.isArray(move)) return false;
  const path = (move as Record<string, unknown>).path;
  if (!Array.isArray(path) || path.length < 2) return false;
  for (const sq of path) {
    if (!Array.isArray(sq) || sq.length !== 2) return false;
    const [r, c] = sq;
    if (!Number.isInteger(r) || !Number.isInteger(c) || !inBounds(r, c) || !isDark(r, c)) {
      return false;
    }
  }
  return true;
}

function evaluateBoard(cells: number[], perspective: number): number {
  let score = 0;
  for (let r = 0; r < CHECKERS_SIZE; r++) {
    for (let c = 0; c < CHECKERS_SIZE; c++) {
      const p = cells[idx(r, c)];
      if (p === 0) continue;
      let val = 0;
      if (p === 1) {
        val = 100 + (7 - r) * 3 + (c >= 2 && c <= 5 ? 4 : 0);
      } else if (p === 2) {
        val = 175 + (c >= 2 && c <= 5 ? 4 : 0);
      } else if (p === -1) {
        val = -(100 + r * 3 + (c >= 2 && c <= 5 ? 4 : 0));
      } else if (p === -2) {
        val = -(175 + (c >= 2 && c <= 5 ? 4 : 0));
      }
      score += val;
    }
  }
  return perspective === 0 ? score : -score;
}

function boardToCells(board: number[][]): number[] {
  const cells = new Array<number>(CHECKERS_SIZE * CHECKERS_SIZE);
  for (let r = 0; r < CHECKERS_SIZE; r++) {
    for (let c = 0; c < CHECKERS_SIZE; c++) {
      cells[idx(r, c)] = board[r][c];
    }
  }
  return cells;
}

export const checkersRules: GameRules<CheckersState, CheckersMove, CheckersView> = {
  kind: 'checkers',
  minSeats: 2,
  maxSeats: 2,

  init(_seed: number, seats: number): CheckersState {
    if (seats !== 2) throw new Error('Checkers needs exactly 2 players.');
    const cells = new Array<number>(CHECKERS_SIZE * CHECKERS_SIZE).fill(0);
    for (let r = 0; r < CHECKERS_SIZE; r++) {
      for (let c = 0; c < CHECKERS_SIZE; c++) {
        if (!isDark(r, c)) continue;
        if (r < 3) cells[idx(r, c)] = -1; // seat 1 at top
        else if (r > 4) cells[idx(r, c)] = 1; // seat 0 at bottom
      }
    }
    return {
      cells,
      turn: 0,
      winners: null,
      noProgress: 0,
      lastPath: null,
    };
  },

  turn(state: CheckersState): number | null {
    return state.turn;
  },

  legalMoves(state: CheckersState, seat: number): CheckersMove[] {
    if (state.turn === null || state.turn !== seat) return [];
    return generateMovesForCells(state.cells, seat).moves;
  },

  apply(state: CheckersState, seat: number, move: CheckersMove): CheckersState {
    if (state.turn === null) throw new Error('This game is already over.');
    if (state.turn !== seat) throw new Error('It is not your turn.');
    if (!isValidMoveShape(move)) throw new Error('Pick a valid move on the dark squares.');

    const { moves, hasJump } = generateMovesForCells(state.cells, seat);
    const matched = moves.find((m) => pathsEqual(m.path, move.path));
    if (!matched) {
      if (hasJump) {
        throw new Error('You must jump when a jump is available, and finish the jump chain.');
      }
      throw new Error('That piece cannot move there.');
    }

    const { cells: nextCells, wasJump, promoted } = applyPathUnchecked(state.cells, seat, matched.path);
    const nextNoProgress = wasJump || promoted ? 0 : state.noProgress + 1;
    const other = seat === 0 ? 1 : 0;

    // Check if opponent has any pieces/moves left.
    const oppMoves = generateMovesForCells(nextCells, other).moves;
    if (oppMoves.length === 0) {
      return {
        cells: nextCells,
        turn: null,
        winners: [seat],
        noProgress: nextNoProgress,
        lastPath: matched.path.map(([r, c]) => [r, c]),
      };
    }

    // 80 moves in a row with no jump and no new king is a tie.
    if (nextNoProgress >= NO_PROGRESS_LIMIT) {
      return {
        cells: nextCells,
        turn: null,
        winners: [0, 1],
        noProgress: nextNoProgress,
        lastPath: matched.path.map(([r, c]) => [r, c]),
      };
    }

    return {
      cells: nextCells,
      turn: other,
      winners: null,
      noProgress: nextNoProgress,
      lastPath: matched.path.map(([r, c]) => [r, c]),
    };
  },

  viewFor(state: CheckersState, _seat: number): CheckersView {
    const board: number[][] = [];
    for (let r = 0; r < CHECKERS_SIZE; r++) {
      board.push(state.cells.slice(r * CHECKERS_SIZE, (r + 1) * CHECKERS_SIZE));
    }
    return {
      size: CHECKERS_SIZE,
      board,
      turn: state.turn,
      winners: state.winners ? state.winners.slice() : null,
      noProgress: state.noProgress,
      lastPath: state.lastPath ? state.lastPath.map(([r, c]) => [r, c]) : null,
    };
  },

  result(state: CheckersState): { winners: number[] } | null {
    if (state.winners === null) return null;
    return { winners: state.winners.slice() };
  },

  botMove(view: CheckersView, moves: CheckersMove[], level: 'easy' | 'medium', seed: number): CheckersMove {
    if (moves.length === 0) throw new Error('No legal moves left.');
    const rng = createRng(seed);
    if (moves.length === 1 || view.turn === null) return moves[0];

    const me = view.turn;
    const opp = me === 0 ? 1 : 0;
    const rootCells = boardToCells(view.board);

    // Easy picks at random, but takes a winning move if one exists.
    if (level === 'easy') {
      for (const move of moves) {
        const { cells: nextCells } = applyPathUnchecked(rootCells, me, move.path);
        if (generateMovesForCells(nextCells, opp).moves.length === 0) {
          return move;
        }
      }
      return moves[Math.floor(rng() * moves.length)];
    }

    // Medium: fast alpha-beta search (3 plies ahead) with a hard node budget to stay < 5 ms.
    let nodesLeft = 4000;
    const search = (
      cells: number[],
      seatToMove: number,
      depth: number,
      alpha: number,
      beta: number,
      noProgress: number
    ): number => {
      if (nodesLeft <= 0 || depth === 0) {
        return evaluateBoard(cells, me);
      }
      nodesLeft--;

      const { moves: legal } = generateMovesForCells(cells, seatToMove);
      if (legal.length === 0) {
        return seatToMove === me ? -10000 - depth : 10000 + depth;
      }

      const maximizing = seatToMove === me;
      let best = maximizing ? -Infinity : Infinity;
      const nextSeat = seatToMove === 0 ? 1 : 0;

      for (const move of legal) {
        const { cells: nextCells, wasJump, promoted } = applyPathUnchecked(cells, seatToMove, move.path);
        const nextNP = wasJump || promoted ? 0 : noProgress + 1;
        const val =
          nextNP >= NO_PROGRESS_LIMIT
            ? 0
            : search(nextCells, nextSeat, depth - 1, alpha, beta, nextNP);

        if (maximizing) {
          if (val > best) best = val;
          if (val > alpha) alpha = val;
        } else {
          if (val < best) best = val;
          if (val < beta) beta = val;
        }
        if (beta <= alpha) break;
      }
      return best;
    };

    let bestScore = -Infinity;
    let bestMoves: CheckersMove[] = [];
    for (const move of moves) {
      const { cells: nextCells, wasJump, promoted } = applyPathUnchecked(rootCells, me, move.path);
      const nextNP = wasJump || promoted ? 0 : view.noProgress + 1;
      const score =
        nextNP >= NO_PROGRESS_LIMIT
          ? 0
          : search(nextCells, opp, 2, -Infinity, Infinity, nextNP);

      if (score > bestScore) {
        bestScore = score;
        bestMoves = [move];
      } else if (score === bestScore) {
        bestMoves.push(move);
      }
    }

    return bestMoves[Math.floor(rng() * bestMoves.length)];
  },
};
