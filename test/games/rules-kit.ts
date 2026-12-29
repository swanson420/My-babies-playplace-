import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { GameRules } from '../../src/games/rules/types.js';

export interface RulesKitOptions<State, Move, View> {
  rules: GameRules<State, Move, View>;
  seats?: number;
  maxMoves: number;
  illegalMoves: Move[];
  /** Returns a copy of state with hidden information altered for `seat`. */
  changeHiddenFor: (state: State, seat: number) => State;
}

/**
 * Shared contract test suite for every game rules file (8a, 8b, 8c, 8d).
 */
export function runRulesKit<State, Move, View>(name: string, options: RulesKitOptions<State, Move, View>) {
  const { rules, maxMoves, illegalMoves, changeHiddenFor } = options;
  const seats = options.seats ?? rules.minSeats;

  describe(`${name} rules kit`, () => {
    /** Plays a whole game with computer players. `look` sees every turn before it's played. */
    const playOut = (seed: number, level: 'easy' | 'medium', look?: (state: State, seat: number, legal: Move[]) => void) => {
      let state = rules.init(seed, seats);
      for (let played = 0; ; played++) {
        const seat = rules.turn(state);
        if (seat === null) return state;
        assert.ok(played < maxMoves, `still going after ${maxMoves} moves`);
        const legal = rules.legalMoves(state, seat);
        assert.ok(legal.length > 0);
        look?.(state, seat, legal);
        const next = rules.apply(state, seat, rules.botMove(rules.viewFor(state, seat), legal, level, seed * 100 + played));
        // The engine saves the state as JSON between moves, so nothing may get lost in it.
        state = JSON.parse(JSON.stringify(next));
        assert.deepEqual(state, next);
      }
    };

    it('finishes 200 bot games across different seeds within maxMoves', () => {
      for (let i = 0; i < 200; i++) {
        const res = rules.result(playOut(1000 + i, i % 2 ? 'medium' : 'easy'));
        assert.ok(res && res.winners.length > 0);
      }
    });

    it('gives the exact same game for the same seed and moves', () => {
      assert.deepEqual(playOut(424242, 'medium'), playOut(424242, 'medium'));
      assert.deepEqual(playOut(424243, 'easy'), playOut(424243, 'easy'));
    });

    it('accepts every legal move and refuses every illegal move', () => {
      const start = rules.init(12345, seats);
      for (const bad of illegalMoves) assert.throws(() => rules.apply(start, rules.turn(start)!, bad));

      // All the way through, not just on the first turn.
      for (let i = 0; i < 6; i++) {
        const end = playOut(500 + i, i % 2 ? 'medium' : 'easy', (state, seat, legal) => {
          const before = JSON.stringify(state);
          for (const move of legal) rules.apply(state, seat, move);
          for (let other = 0; other < seats; other++) {
            if (other === seat) continue;
            assert.deepEqual(rules.legalMoves(state, other), []);
            assert.throws(() => rules.apply(state, other, legal[0]), 'moved out of turn');
          }
          assert.equal(JSON.stringify(state), before, 'apply changed the old state');
        });
        for (let seat = 0; seat < seats; seat++) assert.deepEqual(rules.legalMoves(end, seat), []);
      }
    });

    it('never changes a seat view when hidden info is altered', () => {
      for (let i = 0; i < 6; i++) {
        playOut(700 + i, i % 2 ? 'medium' : 'easy', (state) => {
          for (let seat = 0; seat < seats; seat++) {
            assert.deepEqual(rules.viewFor(changeHiddenFor(state, seat), seat), rules.viewFor(state, seat));
          }
        });
      }
    });
  });
}
