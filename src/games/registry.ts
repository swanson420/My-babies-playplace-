import { battleshipRules } from './rules/battleship.js';
import { checkersRules } from './rules/checkers.js';
import { colorCardsRules } from './rules/color_cards.js';
import { connect4Rules } from './rules/connect4.js';
import type { GameRules } from './rules/types.js';

/** Add new games (8b, 8c, 8d) here with one import and one line. */
const RULES_MAP: Record<string, GameRules<any, any, any>> = {
  [connect4Rules.kind]: connect4Rules,
  [checkersRules.kind]: checkersRules,
  [colorCardsRules.kind]: colorCardsRules,
  [battleshipRules.kind]: battleshipRules,
};

export function getRules(kind: string): GameRules<any, any, any> | null {
  if (!Object.hasOwn(RULES_MAP, kind)) return null;
  return RULES_MAP[kind];
}
