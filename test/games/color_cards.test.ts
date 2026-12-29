import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildDeck, colorCardsRules } from '../../src/games/rules/color_cards.js';
import type { Card, ColorCardsState } from '../../src/games/rules/color_cards.js';
import { createFamily } from '../shared/family.js';
import { runRulesKit } from './rules-kit.js';

function totalCards(state: ColorCardsState): number {
  return (
    state.deck.length +
    state.discard.length +
    state.hands.reduce((sum, h) => sum + h.length, 0)
  );
}

/**
 * Shuffles the deck order and replaces other players' hands with different cards
 * of the same size. Caller's view must stay deeply equal.
 */
function alterHidden(state: ColorCardsState, seat: number): ColorCardsState {
  const newDeck = state.deck.slice().reverse().map((c) => ({ ...c }));
  const newHands = state.hands.map((hand, s) => {
    if (s === seat) return hand.map((c) => ({ ...c }));
    return hand.map((c, idx) => ({
      id: `fake-${s}-${idx}`,
      kind: 'number' as const,
      color: (['red', 'yellow', 'green', 'blue'] as const)[idx % 4],
      value: (idx + 1) % 10,
    }));
  });
  return { ...state, deck: newDeck, hands: newHands };
}

runRulesKit('color_cards (2 players)', {
  rules: colorCardsRules,
  seats: 2,
  maxMoves: 600,
  illegalMoves: [
    { play: 'nonexistent' },
    { keep: true },
    { draw: false } as any,
    {} as any,
  ],
  changeHiddenFor: alterHidden,
});

runRulesKit('color_cards (4 players)', {
  rules: colorCardsRules,
  seats: 4,
  maxMoves: 800,
  illegalMoves: [
    { play: 'nonexistent' },
    { keep: true },
    {} as any,
  ],
  changeHiddenFor: alterHidden,
});

function makeState(overrides: Partial<ColorCardsState>): ColorCardsState {
  const top: Card = { id: 'top', kind: 'number', color: 'red', value: 5 };
  return {
    seed: 1,
    shuffleCount: 0,
    seats: 3,
    deck: [{ id: 'd1', kind: 'number', color: 'blue', value: 1 }],
    discard: [top],
    hands: [[], [], []],
    color: 'red',
    direction: 1,
    turn: 0,
    winners: null,
    drawnCardId: null,
    lastAction: null,
    ...overrides,
  };
}

describe('color_cards rules', () => {
  it('always has 108 cards and starts on a number card', () => {
    const deck = buildDeck();
    assert.equal(deck.length, 108);

    const state = colorCardsRules.init(123, 4);
    assert.equal(totalCards(state), 108);
    assert.equal(state.hands.every((h) => h.length === 7), true);
    assert.equal(state.discard.length, 1);
    assert.equal(state.discard[0].kind, 'number');
    assert.equal(state.color, state.discard[0].color);
  });

  it('still has all 108 cards after every move, even once the deck is reshuffled', () => {
    let reshuffles = 0;
    for (let seed = 0; seed < 60; seed++) {
      let state = colorCardsRules.init(seed, 2 + (seed % 3));
      for (let n = 0; state.turn !== null; n++) {
        const seat = state.turn;
        const move = colorCardsRules.botMove(
          colorCardsRules.viewFor(state, seat),
          colorCardsRules.legalMoves(state, seat),
          'easy',
          seed * 1000 + n
        );
        state = colorCardsRules.apply(state, seat, move);
        const ids = [...state.deck, ...state.discard, ...state.hands.flat()].map((c) => c.id);
        assert.equal(ids.length, 108);
        assert.equal(new Set(ids).size, 108);
      }
      reshuffles += state.shuffleCount;
    }
    assert.ok(reshuffles > 0);
  });

  it('medium saves its Wilds and gets rid of the color it has most of', () => {
    const card = (id: string, color: Card['color'], value: number): Card => ({ id, kind: 'number', color, value });
    const wild: Card = { id: 'w', kind: 'wild', color: null, value: null };
    const pick = (hand: Card[], seed: number) => {
      const state = makeState({ hands: [hand, [card('z', 'blue', 1)], [card('y', 'blue', 2)]] });
      return colorCardsRules.botMove(colorCardsRules.viewFor(state, 0), colorCardsRules.legalMoves(state, 0), 'medium', seed);
    };
    for (let seed = 0; seed < 20; seed++) {
      assert.deepEqual(pick([wild, card('r1', 'red', 1), card('g5', 'green', 5), card('g2', 'green', 2)], seed), { play: 'g5' });
      assert.deepEqual(pick([wild, card('b1', 'blue', 1), card('b2', 'blue', 2), card('g2', 'green', 2)], seed), { play: 'w', color: 'blue' });
    }
  });

  it('handles Skip and Reverse in a 3-player game', () => {
    const skipCard: Card = { id: 's1', kind: 'skip', color: 'red', value: null };
    const filler: Card = { id: 'f1', kind: 'number', color: 'blue', value: 2 };
    const revCard: Card = { id: 'r1', kind: 'reverse', color: 'red', value: null };

    const afterSkip = colorCardsRules.apply(
      makeState({ hands: [[skipCard, filler], [filler], [filler]] }),
      0,
      { play: 's1' }
    );
    assert.equal(afterSkip.turn, 2); // seat 1 skipped

    const afterRev = colorCardsRules.apply(
      makeState({ hands: [[revCard, filler], [filler], [filler]] }),
      0,
      { play: 'r1' }
    );
    assert.equal(afterRev.direction, -1);
    assert.equal(afterRev.turn, 2); // wrapped backward from seat 0 to seat 2
  });

  it('treats Reverse like Skip in a 2-player game', () => {
    const revCard: Card = { id: 'r1', kind: 'reverse', color: 'red', value: null };
    const filler: Card = { id: 'f1', kind: 'number', color: 'blue', value: 2 };

    const afterRev = colorCardsRules.apply(
      makeState({ seats: 2, hands: [[revCard, filler], [filler]] }),
      0,
      { play: 'r1' }
    );
    assert.equal(afterRev.direction, -1);
    assert.equal(afterRev.turn, 0); // stays seat 0's turn
  });

  it('handles Draw Two and Wild Draw Four without stacking', () => {
    const d2: Card = { id: 'd2', kind: 'draw2', color: 'red', value: null };
    const w4: Card = { id: 'w4', kind: 'wild4', color: null, value: null };
    const filler: Card = { id: 'f1', kind: 'number', color: 'blue', value: 2 };
    const deck: Card[] = [
      { id: 'x1', kind: 'number', color: 'green', value: 1 },
      { id: 'x2', kind: 'number', color: 'green', value: 2 },
      { id: 'x3', kind: 'number', color: 'green', value: 3 },
      { id: 'x4', kind: 'number', color: 'green', value: 4 },
    ];

    // Draw Two makes seat 1 draw 2 and skips to seat 2
    const afterD2 = colorCardsRules.apply(
      makeState({ deck, hands: [[d2, filler], [filler], [filler]] }),
      0,
      { play: 'd2' }
    );
    assert.equal(afterD2.hands[1].length, 3);
    assert.equal(afterD2.turn, 2);

    // Wild Draw Four can always be played (even when player has a matching color card)
    const afterW4 = colorCardsRules.apply(
      makeState({ deck, hands: [[w4, { id: 'm', kind: 'number', color: 'red', value: 1 }], [filler], [filler]] }),
      0,
      { play: 'w4', color: 'blue' }
    );
    assert.equal(afterW4.color, 'blue');
    assert.equal(afterW4.hands[1].length, 5);
    assert.equal(afterW4.turn, 2);
  });

  it('reshuffles played cards when the deck runs out, and passes if nothing is left', () => {
    const filler: Card = { id: 'f1', kind: 'number', color: 'green', value: 9 };
    const top: Card = { id: 'top', kind: 'number', color: 'red', value: 5 };
    const old1: Card = { id: 'old1', kind: 'number', color: 'yellow', value: 1 };
    const old2: Card = { id: 'old2', kind: 'number', color: 'blue', value: 2 };

    // Empty deck, 2 old cards underneath top card: draws 1 and leaves top on discard.
    const reshuffled = colorCardsRules.apply(
      makeState({
        seats: 2,
        deck: [],
        discard: [old1, old2, top],
        hands: [[filler], [filler]],
      }),
      0,
      { draw: true }
    );
    assert.equal(reshuffled.hands[0].length, 2);
    assert.equal(reshuffled.discard.length, 1);
    assert.equal(reshuffled.discard[0].id, 'top');
    assert.equal(reshuffled.deck.length, 1);
    assert.equal(reshuffled.lastAction?.type, 'draw');

    // Truly empty deck and only top card left: turn passes.
    const passed = colorCardsRules.apply(
      makeState({
        seats: 2,
        deck: [],
        discard: [top],
        hands: [[filler], [filler]],
      }),
      0,
      { draw: true }
    );
    assert.equal(passed.turn, 1);
    assert.equal(passed.lastAction?.type, 'pass');
  });

  it('never leaks the deck, other hands, or drawn card id in any view', () => {
    const state = colorCardsRules.init(55, 3);
    const v0 = colorCardsRules.viewFor(state, 0);
    assert.equal((v0 as any).deck, undefined);
    assert.equal((v0 as any).hands, undefined);
    assert.equal((v0 as any).discard, undefined);
    assert.equal((v0 as any).seed, undefined);
    assert.deepEqual(v0.handCounts, [7, 7, 7]);

    // Force seat 0 to draw a playable card and confirm seat 1 sees "draw" without the card ID.
    const drawState = makeState({
      seats: 2,
      deck: [{ id: 'secret-red', kind: 'number', color: 'red', value: 9 }],
      hands: [
        [{ id: 'g1', kind: 'number', color: 'green', value: 1 }],
        [{ id: 'y1', kind: 'number', color: 'yellow', value: 2 }],
      ],
    });
    const afterDraw = colorCardsRules.apply(drawState, 0, { draw: true });
    assert.equal(afterDraw.drawnCardId, 'secret-red');
    assert.equal(colorCardsRules.viewFor(afterDraw, 0).drawnCardId, 'secret-red');

    const otherView = colorCardsRules.viewFor(afterDraw, 1);
    assert.equal(otherView.drawnCardId, null);
    assert.deepEqual(otherView.lastAction, { by: 0, type: 'draw', count: 1 });
    assert.equal(JSON.stringify(otherView).includes('secret-red'), false);
  });

  it('runs a color_cards game through /games routes', async () => {
    const { send } = await createFamily();
    const created = await send('kid1', 'POST /games', {
      id: 'cc-online-1',
      kind: 'color_cards',
      mode: 'online',
      opponents: ['kid2', 'kid3'],
    });
    assert.equal(created.status, 200);
    assert.equal(created.game.kind, 'color_cards');
    assert.equal(created.game.view.hand.length, 7);
    assert.deepEqual(created.game.view.handCounts, [7, 7, 7]);
    assert.equal(created.game.view.deck, undefined);
    assert.equal(created.game.view.hands, undefined);
  });
});
