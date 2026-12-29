import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkersRules, CHECKERS_SIZE, NO_PROGRESS_LIMIT } from '../../src/games/rules/checkers.js';
import type { CheckersState } from '../../src/games/rules/checkers.js';
import { createFamily } from '../shared/family.js';
import { runRulesKit } from './rules-kit.js';

function emptyState(turn = 0, noProgress = 0): CheckersState {
  return {
    cells: new Array(CHECKERS_SIZE * CHECKERS_SIZE).fill(0),
    turn,
    winners: null,
    noProgress,
    lastPath: null,
  };
}

function setPiece(state: CheckersState, r: number, c: number, piece: number): void {
  state.cells[r * CHECKERS_SIZE + c] = piece;
}

runRulesKit('checkers', {
  rules: checkersRules,
  seats: 2,
  maxMoves: 400,
  illegalMoves: [
    { path: [[5, 0], [5, 0]] },
    { path: [[5, 0], [4, 0]] }, // light square
    { path: [[5, 0], [6, 1]] }, // backward for non-king
    { path: [] },
  ],
  changeHiddenFor: (state) => ({
    ...state,
    cells: state.cells.slice(),
    winners: state.winners ? state.winners.slice() : null,
    lastPath: structuredClone(state.lastPath),
  }),
});

describe('checkers rules', () => {
  it('forces jumps and requires finishing a jump chain', () => {
    const s = emptyState(0);
    setPiece(s, 5, 2, 1); // seat 0 man
    setPiece(s, 4, 3, -1); // enemy 1
    setPiece(s, 2, 5, -1); // enemy 2
    setPiece(s, 5, 0, 1); // another seat 0 man that could do a simple step

    // Simple step must be refused while a jump is available.
    assert.throws(() => checkersRules.apply(s, 0, { path: [[5, 0], [4, 1]] }));

    // Stopping halfway through a double jump must be refused.
    assert.throws(() => checkersRules.apply(s, 0, { path: [[5, 2], [3, 4]] }));

    // Full double jump succeeds and clears both captured enemies.
    const legal = checkersRules.legalMoves(s, 0);
    assert.deepEqual(legal, [{ path: [[5, 2], [3, 4], [1, 6]] }]);

    const after = checkersRules.apply(s, 0, legal[0]);
    assert.equal(after.cells[4 * 8 + 3], 0);
    assert.equal(after.cells[2 * 8 + 5], 0);
    assert.equal(after.cells[1 * 8 + 6], 1);
    assert.deepEqual(after.winners, [0]); // opponent has no pieces left
  });

  it('promotes on the far side and ends the move immediately', () => {
    const s = emptyState(0);
    setPiece(s, 2, 3, 1); // seat 0 man
    setPiece(s, 1, 4, -1); // enemy to jump onto king row (0, 5)
    setPiece(s, 1, 6, -1); // enemy that a king could otherwise jump back over

    const after = checkersRules.apply(s, 0, { path: [[2, 3], [0, 5]] });
    assert.equal(after.cells[0 * 8 + 5], 2); // became a king
    assert.equal(after.cells[1 * 8 + 6], -1); // NOT jumped because move ended on promotion
    assert.equal(after.turn, 1);
  });

  it('lets kings move and jump in both directions', () => {
    const s = emptyState(0);
    setPiece(s, 3, 4, 2); // seat 0 king
    setPiece(s, 7, 0, -1); // keep opponent alive

    const moves = checkersRules.legalMoves(s, 0);
    assert.equal(moves.length, 4); // all 4 diagonals
    const backward = checkersRules.apply(s, 0, { path: [[3, 4], [4, 5]] });
    assert.equal(backward.cells[4 * 8 + 5], 2);

    // Backward jump with a king
    const j = emptyState(0);
    setPiece(j, 3, 4, 2);
    setPiece(j, 4, 5, -1);
    setPiece(j, 7, 0, -1);
    const afterJump = checkersRules.apply(j, 0, { path: [[3, 4], [5, 6]] });
    assert.equal(afterJump.cells[4 * 8 + 5], 0);
    assert.equal(afterJump.cells[5 * 8 + 6], 2);
  });

  it('declares a tie after 80 moves with no jump and no new king', () => {
    const s = emptyState(0, NO_PROGRESS_LIMIT - 1);
    setPiece(s, 3, 4, 2);
    setPiece(s, 6, 1, -2);

    const tied = checkersRules.apply(s, 0, { path: [[3, 4], [2, 3]] });
    assert.equal(tied.turn, null);
    assert.deepEqual(tied.winners, [0, 1]);
    assert.equal(tied.noProgress, NO_PROGRESS_LIMIT);
  });

  it('lets a king jump in a circle and land back where it started', () => {
    const s = emptyState(0);
    setPiece(s, 2, 3, 2);
    for (const [r, c] of [[3, 4], [5, 4], [5, 2], [3, 2]]) setPiece(s, r, c, -1);
    setPiece(s, 0, 7, -1);

    const after = checkersRules.apply(s, 0, { path: [[2, 3], [4, 5], [6, 3], [4, 1], [2, 3]] });
    assert.deepEqual(after.cells.flatMap((p, i) => (p ? [[i, p]] : [])), [[7, -1], [19, 2]]);
  });

  it('medium beats easy, and stays under 5 ms even with kings everywhere', () => {
    for (let g = 0; g < 10; g++) {
      const medium = g % 2;
      let s = checkersRules.init(1, 2);
      for (let n = 0; s.turn !== null; n++) {
        const level = s.turn === medium ? 'medium' : 'easy';
        const move = checkersRules.botMove(checkersRules.viewFor(s, s.turn), checkersRules.legalMoves(s, s.turn), level, g * 1000 + n);
        s = checkersRules.apply(s, s.turn, move);
      }
      assert.deepEqual(s.winners, [medium]);
    }

    const busy = emptyState(0);
    for (const i of [1, 8, 10, 14, 46, 53, 55, 58]) busy.cells[i] = 2;
    for (const i of [7, 12, 24, 26, 28, 30, 33, 42]) busy.cells[i] = -2;
    const view = checkersRules.viewFor(busy, 0);
    const legal = checkersRules.legalMoves(busy, 0);
    assert.ok(legal.length > 5);
    // The best of 20, so a busy computer doesn't fail the test.
    let best = Infinity;
    for (let i = 0; i < 20; i++) {
      const start = performance.now();
      checkersRules.botMove(view, legal, 'medium', i);
      best = Math.min(best, performance.now() - start);
    }
    assert.ok(best < 5, `took ${best} ms`);
  });

  it('runs a checkers game through /games routes', async () => {
    const { send } = await createFamily();
    const created = await send('kid1', 'POST /games', {
      id: 'chk-online-1',
      kind: 'checkers',
      mode: 'online',
      opponents: ['kid2'],
    });
    assert.equal(created.status, 200);
    assert.equal(created.game.kind, 'checkers');
    assert.equal(created.game.legalMoves.length, 7);
  });
});
