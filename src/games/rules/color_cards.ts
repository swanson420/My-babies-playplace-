import { createRng } from './types.js';
import type { GameRules } from './types.js';

export type CardColor = 'red' | 'yellow' | 'green' | 'blue';
export type CardKind = 'number' | 'skip' | 'reverse' | 'draw2' | 'wild' | 'wild4';

export interface Card {
  id: string;
  kind: CardKind;
  color: CardColor | null;
  value: number | null;
}

export type ColorCardsMove =
  | { play: string; color?: CardColor }
  | { draw: true }
  | { keep: true };

export interface LastAction {
  by: number;
  type: 'play' | 'draw' | 'keep' | 'pass';
  count?: number;
}

export interface ColorCardsState {
  seed: number;
  shuffleCount: number;
  seats: number;
  deck: Card[];
  discard: Card[];
  hands: Card[][];
  color: CardColor;
  direction: 1 | -1;
  turn: number | null;
  winners: number[] | null;
  drawnCardId: string | null;
  lastAction: LastAction | null;
}

export interface ColorCardsView {
  hand: Card[];
  handCounts: number[];
  topCard: Card;
  color: CardColor;
  direction: 1 | -1;
  turn: number | null;
  winners: number[] | null;
  drawnCardId: string | null;
  lastAction: LastAction | null;
}

export const COLORS: ReadonlyArray<CardColor> = ['red', 'yellow', 'green', 'blue'];
const HAND_SIZE = 7;

export function buildDeck(): Card[] {
  const deck: Card[] = [];
  let seq = 0;
  const nextId = () => `c${seq++}`;

  for (const color of COLORS) {
    // One 0 per color
    deck.push({ id: nextId(), kind: 'number', color, value: 0 });
    // Two each of 1..9 per color
    for (let value = 1; value <= 9; value++) {
      deck.push({ id: nextId(), kind: 'number', color, value });
      deck.push({ id: nextId(), kind: 'number', color, value });
    }
    // Two each of skip, reverse, draw2 per color
    for (let copy = 0; copy < 2; copy++) {
      deck.push({ id: nextId(), kind: 'skip', color, value: null });
      deck.push({ id: nextId(), kind: 'reverse', color, value: null });
      deck.push({ id: nextId(), kind: 'draw2', color, value: null });
    }
  }

  // 4 Wilds and 4 Wild Draw Fours
  for (let i = 0; i < 4; i++) {
    deck.push({ id: nextId(), kind: 'wild', color: null, value: null });
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ id: nextId(), kind: 'wild4', color: null, value: null });
  }

  return deck;
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function cloneCard(card: Card): Card {
  return { id: card.id, kind: card.kind, color: card.color, value: card.value };
}

function cloneState(state: ColorCardsState): ColorCardsState {
  return {
    seed: state.seed,
    shuffleCount: state.shuffleCount,
    seats: state.seats,
    deck: state.deck.map(cloneCard),
    discard: state.discard.map(cloneCard),
    hands: state.hands.map((hand) => hand.map(cloneCard)),
    color: state.color,
    direction: state.direction,
    turn: state.turn,
    winners: state.winners ? state.winners.slice() : null,
    drawnCardId: state.drawnCardId,
    lastAction: state.lastAction ? { ...state.lastAction } : null,
  };
}

function isWild(card: Card): boolean {
  return card.kind === 'wild' || card.kind === 'wild4';
}

function isCardColor(value: unknown): value is CardColor {
  return value === 'red' || value === 'yellow' || value === 'green' || value === 'blue';
}

export function cardFits(card: Card, top: Card, activeColor: CardColor): boolean {
  if (isWild(card)) return true;
  if (card.color === activeColor) return true;
  if (card.kind === 'number' && top.kind === 'number' && card.value === top.value) return true;
  if (card.kind !== 'number' && top.kind === card.kind) return true;
  return false;
}

function nextSeat(seat: number, seats: number, direction: 1 | -1, steps = 1): number {
  return (((seat + direction * steps) % seats) + seats) % seats;
}

/**
 * Draws up to `count` cards from the deck. When the deck runs out, shuffles all
 * played cards except the top card back into a new deck.
 */
function drawFromDeck(state: ColorCardsState, count: number): Card[] {
  const drawn: Card[] = [];
  for (let i = 0; i < count; i++) {
    if (state.deck.length === 0) {
      if (state.discard.length <= 1) break;
      const top = state.discard[state.discard.length - 1];
      const toShuffle = state.discard.slice(0, -1);
      const rng = createRng((state.seed ^ Math.imul(state.shuffleCount + 1, 2654435761)) >>> 0);
      state.deck = shuffle(toShuffle, rng);
      state.discard = [top];
      state.shuffleCount += 1;
    }
    const card = state.deck.pop();
    if (!card) break;
    drawn.push(card);
  }
  return drawn;
}

function pushPlayMoves(moves: ColorCardsMove[], card: Card): void {
  if (isWild(card)) {
    for (const color of COLORS) {
      moves.push({ play: card.id, color });
    }
  } else {
    moves.push({ play: card.id });
  }
}

function mostCommonColor(hand: Card[], excludeCardId: string | null, rng: () => number): CardColor {
  const counts: Record<CardColor, number> = { red: 0, yellow: 0, green: 0, blue: 0 };
  for (const card of hand) {
    if (card.id === excludeCardId || !card.color) continue;
    counts[card.color]++;
  }
  let bestCount = -1;
  let best: CardColor[] = [];
  for (const color of COLORS) {
    if (counts[color] > bestCount) {
      bestCount = counts[color];
      best = [color];
    } else if (counts[color] === bestCount) {
      best.push(color);
    }
  }
  return best[Math.floor(rng() * best.length)];
}

export const colorCardsRules: GameRules<ColorCardsState, ColorCardsMove, ColorCardsView> = {
  kind: 'color_cards',
  minSeats: 2,
  maxSeats: 4,

  init(seed: number, seats: number): ColorCardsState {
    if (!Number.isInteger(seats) || seats < 2 || seats > 4) {
      throw new Error('Color Cards needs 2 to 4 players.');
    }
    const rng = createRng(seed >>> 0);
    const deck = shuffle(buildDeck(), rng);

    const hands: Card[][] = Array.from({ length: seats }, () => []);
    for (let round = 0; round < HAND_SIZE; round++) {
      for (let s = 0; s < seats; s++) {
        hands[s].push(deck.pop()!);
      }
    }

    // The first card turned up is always a number card.
    let firstIdx = -1;
    for (let i = deck.length - 1; i >= 0; i--) {
      if (deck[i].kind === 'number') {
        firstIdx = i;
        break;
      }
    }
    if (firstIdx === -1) throw new Error('Could not find a starting number card.');
    const [topCard] = deck.splice(firstIdx, 1);

    return {
      seed: seed >>> 0,
      shuffleCount: 0,
      seats,
      deck,
      discard: [topCard],
      hands,
      color: topCard.color as CardColor,
      direction: 1,
      turn: 0,
      winners: null,
      drawnCardId: null,
      lastAction: null,
    };
  },

  turn(state: ColorCardsState): number | null {
    return state.turn;
  },

  legalMoves(state: ColorCardsState, seat: number): ColorCardsMove[] {
    if (state.turn === null || state.turn !== seat) return [];
    const hand = state.hands[seat];
    const top = state.discard[state.discard.length - 1];

    // After drawing a playable card, you may play it or keep it.
    if (state.drawnCardId !== null) {
      const drawn = hand.find((c) => c.id === state.drawnCardId);
      const moves: ColorCardsMove[] = [];
      if (drawn && cardFits(drawn, top, state.color)) {
        pushPlayMoves(moves, drawn);
      }
      moves.push({ keep: true });
      return moves;
    }

    const moves: ColorCardsMove[] = [];
    for (const card of hand) {
      if (cardFits(card, top, state.color)) {
        pushPlayMoves(moves, card);
      }
    }

    if (moves.length === 0) {
      return [{ draw: true }];
    }
    return moves;
  },

  apply(state: ColorCardsState, seat: number, move: ColorCardsMove): ColorCardsState {
    if (state.turn === null) throw new Error('This game is already over.');
    if (state.turn !== seat) throw new Error('It is not your turn.');
    if (move === null || typeof move !== 'object' || Array.isArray(move)) {
      throw new Error('Pick a card to play or draw one.');
    }

    const next = cloneState(state);
    const hand = next.hands[seat];
    const top = next.discard[next.discard.length - 1];

    // Keep the card you just drew and end your turn.
    if ('keep' in move) {
      if (move.keep !== true || next.drawnCardId === null) {
        throw new Error('You can only keep a card right after drawing it.');
      }
      next.drawnCardId = null;
      next.lastAction = { by: seat, type: 'keep' };
      next.turn = nextSeat(seat, next.seats, next.direction, 1);
      return next;
    }

    // Draw one card.
    if ('draw' in move) {
      if (move.draw !== true) {
        throw new Error('Send draw: true to draw a card.');
      }
      if (next.drawnCardId !== null) {
        throw new Error('You already drew a card this turn.');
      }
      if (hand.some((c) => cardFits(c, top, next.color))) {
        throw new Error('You have a card you can play.');
      }

      const drawn = drawFromDeck(next, 1);
      if (drawn.length === 0) {
        // Still nothing to draw: the turn just passes.
        next.lastAction = { by: seat, type: 'pass' };
        next.turn = nextSeat(seat, next.seats, next.direction, 1);
        return next;
      }

      const card = drawn[0];
      hand.push(card);
      next.lastAction = { by: seat, type: 'draw', count: 1 };

      if (cardFits(card, top, next.color)) {
        next.drawnCardId = card.id;
        return next;
      }

      next.drawnCardId = null;
      next.turn = nextSeat(seat, next.seats, next.direction, 1);
      return next;
    }

    // Play a card.
    if ('play' in move) {
      if (typeof move.play !== 'string' || move.play.length === 0) {
        throw new Error('Pick a card to play.');
      }
      if (next.drawnCardId !== null && move.play !== next.drawnCardId) {
        throw new Error('After drawing, you can only play that card or keep it.');
      }

      const cardIdx = hand.findIndex((c) => c.id === move.play);
      if (cardIdx === -1) {
        throw new Error('You do not have that card.');
      }
      const card = hand[cardIdx];
      if (!cardFits(card, top, next.color)) {
        throw new Error('That card does not match.');
      }

      let nextColor: CardColor;
      if (isWild(card)) {
        if (!isCardColor(move.color)) {
          throw new Error('Pick red, yellow, green, or blue.');
        }
        nextColor = move.color;
      } else {
        if (move.color !== undefined) {
          throw new Error('Only wild cards pick a new color.');
        }
        nextColor = card.color as CardColor;
      }

      hand.splice(cardIdx, 1);
      next.discard.push(card);
      next.color = nextColor;
      next.drawnCardId = null;
      next.lastAction = { by: seat, type: 'play' };

      // First one out of cards wins.
      if (hand.length === 0) {
        next.turn = null;
        next.winners = [seat];
        return next;
      }

      if (card.kind === 'skip') {
        next.turn = nextSeat(seat, next.seats, next.direction, 2);
      } else if (card.kind === 'reverse') {
        next.direction = next.direction === 1 ? -1 : 1;
        // With 2 players, Reverse works like Skip.
        const step = next.seats === 2 ? 2 : 1;
        next.turn = nextSeat(seat, next.seats, next.direction, step);
      } else if (card.kind === 'draw2') {
        const victim = nextSeat(seat, next.seats, next.direction, 1);
        const penalty = drawFromDeck(next, 2);
        next.hands[victim].push(...penalty);
        next.turn = nextSeat(seat, next.seats, next.direction, 2);
      } else if (card.kind === 'wild4') {
        const victim = nextSeat(seat, next.seats, next.direction, 1);
        const penalty = drawFromDeck(next, 4);
        next.hands[victim].push(...penalty);
        next.turn = nextSeat(seat, next.seats, next.direction, 2);
      } else {
        next.turn = nextSeat(seat, next.seats, next.direction, 1);
      }

      return next;
    }

    throw new Error('Pick a card to play or draw one.');
  },

  viewFor(state: ColorCardsState, seat: number): ColorCardsView {
    const top = state.discard[state.discard.length - 1];
    // Never include the deck, its order, discard history, seed, or anyone else's cards.
    return {
      hand: state.hands[seat].map(cloneCard),
      handCounts: state.hands.map((h) => h.length),
      topCard: cloneCard(top),
      color: state.color,
      direction: state.direction,
      turn: state.turn,
      winners: state.winners ? state.winners.slice() : null,
      drawnCardId: state.turn === seat ? state.drawnCardId : null,
      lastAction: state.lastAction ? { ...state.lastAction } : null,
    };
  },

  result(state: ColorCardsState): { winners: number[] } | null {
    if (state.winners === null) return null;
    return { winners: state.winners.slice() };
  },

  botMove(view: ColorCardsView, moves: ColorCardsMove[], level: 'easy' | 'medium', seed: number): ColorCardsMove {
    if (moves.length === 0) throw new Error('No legal moves left.');
    const rng = createRng(seed);

    if (level === 'easy' || moves.length === 1) {
      return moves[Math.floor(rng() * moves.length)];
    }

    const playMoves = moves.filter((m): m is { play: string; color?: CardColor } => 'play' in m);
    if (playMoves.length === 0) {
      return moves[0];
    }

    const cardById = new Map(view.hand.map((c) => [c.id, c]));

    // Medium saves its Wilds whenever it has a normal card it can play.
    const nonWildPlays = playMoves.filter((m) => {
      const card = cardById.get(m.play);
      return card !== undefined && !isWild(card);
    });

    if (nonWildPlays.length > 0) {
      const counts: Record<CardColor, number> = { red: 0, yellow: 0, green: 0, blue: 0 };
      for (const c of view.hand) {
        if (c.color) counts[c.color]++;
      }

      let bestScore = -1;
      let best: ColorCardsMove[] = [];
      for (const m of nonWildPlays) {
        const card = cardById.get(m.play)!;
        const score = card.color ? counts[card.color] : 0;
        if (score > bestScore) {
          bestScore = score;
          best = [m];
        } else if (score === bestScore) {
          best.push(m);
        }
      }
      return best[Math.floor(rng() * best.length)];
    }

    // Only Wild plays left: pick the wild move choosing the color the bot has most of.
    const chosenCardId = playMoves[0].play;
    const chosenColor = mostCommonColor(view.hand, chosenCardId, rng);
    const matching = playMoves.find((m) => m.play === chosenCardId && m.color === chosenColor);
    return matching ?? playMoves[0];
  },
};
