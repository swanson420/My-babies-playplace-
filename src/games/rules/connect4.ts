import { createRng } from './types.js';
import type { GameRules } from './types.js';

export const CONNECT4_ROWS = 6;
export const CONNECT4_COLS = 7;

export interface Connect4Move {
  col: number;
}

export interface Connect4CellPos {
  row: number;
  col: number;
}

export interface Connect4State {
  /** Flat row-major grid: -1 empty, 0 seat 0, 1 seat 1. Row 0 is top. */
  cells: number[];
  turn: number | null;
  winners: number[] | null;
  moves: number;
  lastMove: { row: number; col: number; seat: number } | null;
  winningCells: Connect4CellPos[] | null;
}

export interface Connect4View {
  rows: number;
  cols: number;
  board: number[][];
  turn: number | null;
  winners: number[] | null;
  lastMove: { row: number; col: number; seat: number } | null;
  winningCells: Connect4CellPos[] | null;
}

const DIRECTIONS: ReadonlyArray<[number, number]> = [
  [0, 1],  // across
  [1, 0],  // down
  [1, 1],  // diagonal down-right
  [1, -1], // diagonal down-left
];

function idx(row: number, col: number): number {
  return row * CONNECT4_COLS + col;
}

function findLandingRow(cells: number[], col: number): number {
  for (let row = CONNECT4_ROWS - 1; row >= 0; row--) {
    if (cells[idx(row, col)] === -1) return row;
  }
  return -1;
}

function findWinningLine(
  cells: number[],
  row: number,
  col: number,
  seat: number
): Connect4CellPos[] | null {
  for (const [dr, dc] of DIRECTIONS) {
    const line: Connect4CellPos[] = [{ row, col }];

    for (let step = 1; step < 4; step++) {
      const r = row + dr * step;
      const c = col + dc * step;
      if (r < 0 || r >= CONNECT4_ROWS || c < 0 || c >= CONNECT4_COLS) break;
      if (cells[idx(r, c)] !== seat) break;
      line.push({ row: r, col: c });
    }

    for (let step = 1; step < 4; step++) {
      const r = row - dr * step;
      const c = col - dc * step;
      if (r < 0 || r >= CONNECT4_ROWS || c < 0 || c >= CONNECT4_COLS) break;
      if (cells[idx(r, c)] !== seat) break;
      line.unshift({ row: r, col: c });
    }

    if (line.length >= 4) return line;
  }
  return null;
}

function boardHasWinAt(board: number[][], row: number, col: number, seat: number): boolean {
  for (const [dr, dc] of DIRECTIONS) {
    let count = 1;
    for (let step = 1; step < 4; step++) {
      const r = row + dr * step;
      const c = col + dc * step;
      if (r < 0 || r >= CONNECT4_ROWS || c < 0 || c >= CONNECT4_COLS) break;
      if (board[r][c] !== seat) break;
      count++;
    }
    for (let step = 1; step < 4; step++) {
      const r = row - dr * step;
      const c = col - dc * step;
      if (r < 0 || r >= CONNECT4_ROWS || c < 0 || c >= CONNECT4_COLS) break;
      if (board[r][c] !== seat) break;
      count++;
    }
    if (count >= 4) return true;
  }
  return false;
}

function findBoardLandingRow(board: number[][], col: number): number {
  for (let row = CONNECT4_ROWS - 1; row >= 0; row--) {
    if (board[row][col] === -1) return row;
  }
  return -1;
}

function isValidMoveShape(move: unknown): move is Connect4Move {
  if (move === null || typeof move !== 'object' || Array.isArray(move)) return false;
  const col = (move as Record<string, unknown>).col;
  return typeof col === 'number' && Number.isInteger(col) && col >= 0 && col < CONNECT4_COLS;
}

export const connect4Rules: GameRules<Connect4State, Connect4Move, Connect4View> = {
  kind: 'connect4',
  minSeats: 2,
  maxSeats: 2,

  init(_seed: number, seats: number): Connect4State {
    if (seats !== 2) throw new Error('Connect Four needs exactly 2 players.');
    return {
      cells: new Array(CONNECT4_ROWS * CONNECT4_COLS).fill(-1),
      turn: 0,
      winners: null,
      moves: 0,
      lastMove: null,
      winningCells: null,
    };
  },

  turn(state: Connect4State): number | null {
    return state.turn;
  },

  legalMoves(state: Connect4State, seat: number): Connect4Move[] {
    if (state.turn === null || state.turn !== seat) return [];
    const moves: Connect4Move[] = [];
    for (let col = 0; col < CONNECT4_COLS; col++) {
      if (state.cells[idx(0, col)] === -1) moves.push({ col });
    }
    return moves;
  },

  apply(state: Connect4State, seat: number, move: Connect4Move): Connect4State {
    if (state.turn === null) throw new Error('This game is already over.');
    if (state.turn !== seat) throw new Error('It is not your turn.');
    if (!isValidMoveShape(move)) throw new Error('Pick a column from 0 to 6.');

    const row = findLandingRow(state.cells, move.col);
    if (row === -1) throw new Error('That column is full.');

    const cells = state.cells.slice();
    cells[idx(row, move.col)] = seat;
    const moves = state.moves + 1;
    const winningCells = findWinningLine(cells, row, move.col, seat);

    if (winningCells) {
      return {
        cells,
        turn: null,
        winners: [seat],
        moves,
        lastMove: { row, col: move.col, seat },
        winningCells,
      };
    }

    if (moves >= CONNECT4_ROWS * CONNECT4_COLS) {
      return {
        cells,
        turn: null,
        winners: [0, 1],
        moves,
        lastMove: { row, col: move.col, seat },
        winningCells: null,
      };
    }

    return {
      cells,
      turn: seat === 0 ? 1 : 0,
      winners: null,
      moves,
      lastMove: { row, col: move.col, seat },
      winningCells: null,
    };
  },

  viewFor(state: Connect4State, _seat: number): Connect4View {
    const board: number[][] = [];
    for (let row = 0; row < CONNECT4_ROWS; row++) {
      board.push(state.cells.slice(row * CONNECT4_COLS, (row + 1) * CONNECT4_COLS));
    }
    return {
      rows: CONNECT4_ROWS,
      cols: CONNECT4_COLS,
      board,
      turn: state.turn,
      winners: state.winners ? state.winners.slice() : null,
      lastMove: state.lastMove ? { ...state.lastMove } : null,
      winningCells: state.winningCells ? state.winningCells.map((p) => ({ ...p })) : null,
    };
  },

  result(state: Connect4State): { winners: number[] } | null {
    if (state.winners === null) return null;
    return { winners: state.winners.slice() };
  },

  botMove(view: Connect4View, moves: Connect4Move[], level: 'easy' | 'medium', seed: number): Connect4Move {
    if (moves.length === 0) throw new Error('No legal moves left.');
    const rng = createRng(seed);

    if (level === 'easy' || view.turn === null) {
      return moves[Math.floor(rng() * moves.length)];
    }

    const me = view.turn;
    const opp = me === 0 ? 1 : 0;

    // 1. Take an immediate winning move.
    for (const move of moves) {
      const row = findBoardLandingRow(view.board, move.col);
      if (row === -1) continue;
      view.board[row][move.col] = me;
      const wins = boardHasWinAt(view.board, row, move.col, me);
      view.board[row][move.col] = -1;
      if (wins) return move;
    }

    // 2. Block the opponent's immediate winning move.
    for (const move of moves) {
      const row = findBoardLandingRow(view.board, move.col);
      if (row === -1) continue;
      view.board[row][move.col] = opp;
      const oppWins = boardHasWinAt(view.board, row, move.col, opp);
      view.board[row][move.col] = -1;
      if (oppWins) return move;
    }

    // 3. Avoid moves that hand the opponent a winning move directly above, if possible.
    const safeMoves = moves.filter((move) => {
      const row = findBoardLandingRow(view.board, move.col);
      if (row <= 0) return true;
      view.board[row][move.col] = me;
      view.board[row - 1][move.col] = opp;
      const handsWin = boardHasWinAt(view.board, row - 1, move.col, opp);
      view.board[row - 1][move.col] = -1;
      view.board[row][move.col] = -1;
      return !handsWin;
    });

    const candidates = safeMoves.length > 0 ? safeMoves : moves;

    // 4. Prefer center columns with light random jitter.
    let bestScore = -Infinity;
    let best: Connect4Move[] = [];
    for (const move of candidates) {
      const score = 3 - Math.abs(3 - move.col);
      if (score > bestScore) {
        bestScore = score;
        best = [move];
      } else if (score === bestScore) {
        best.push(move);
      }
    }

    return best[Math.floor(rng() * best.length)];
  },
};
