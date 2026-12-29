import { listPeople } from '../accounts/index.js';
import type { AccountsEnv } from '../accounts/index.js';
import { getEarned, planCredit } from '../coins/index.js';
import type { CoinsEnv } from '../coins/index.js';
import { planForgetNotice, planNotice, planReadNotice } from '../notices/index.js';
import type { NoticesEnv } from '../notices/index.js';
import { requireFeature, whoHasFeature } from '../switches/index.js';
import type { SwitchesEnv } from '../switches/index.js';
import type { D1PreparedStatement } from '../shared/db.js';
import { AppError, json, readJson, safeDecode } from '../shared/http.js';
import { getRules } from './registry.js';
import type { GameRules } from './rules/types.js';

export interface GamesEnv extends AccountsEnv, SwitchesEnv, NoticesEnv, CoinsEnv {}

type GameMode = 'online' | 'bot' | 'local';
type GameStatus = 'playing' | 'finished' | 'ended';
type BotLevel = 'easy' | 'medium';

interface GameRow {
  id: string;
  kind: string;
  mode: GameMode;
  status: GameStatus;
  created_by: string;
  seed: number;
  state_json: string;
  move_count: number;
  turn_seat: number | null;
  winners_json: string | null;
  bot_level: BotLevel | null;
  created_at: number;
  updated_at: number;
}

interface PlayerRow {
  game_id: string;
  seat: number;
  account_id: string | null;
  is_bot: number;
  display_name: string;
}

interface MoveRow {
  game_id: string;
  number: number;
  seat: number;
  account_id: string | null;
  move_json: string;
  created_at: number;
}

interface PublicPlayer {
  seat: number;
  accountId: string | null;
  isBot: boolean;
  displayName: string;
}

interface PublicGame {
  id: string;
  kind: string;
  mode: GameMode;
  players: PublicPlayer[];
  moveCount: number;
  status: GameStatus;
  turn: number | null;
  yourSeat: number;
  view: unknown;
  legalMoves: unknown[];
  winners: number[] | null;
  coinsEarned: number;
}

const MAX_ID_LENGTH = 64;
const MAX_NAME_LENGTH = 32;
const MAX_BOT_CHAIN = 50;
const MAX_FINISHED_LIST = 20;
const MAX_MOVE_JSON = 2000;
const CONTROL_OR_INVISIBLE = /[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

function freshSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] >>> 0;
}

function noticeKey(gameId: string): string {
  return `game:${gameId}`;
}

function coinSource(gameId: string): string {
  return `game:${gameId}`;
}

function isValidGameId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_ID_LENGTH &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

function cleanLocalName(value: unknown): string {
  if (typeof value !== 'string') {
    throw new AppError(400, 'INVALID_GAME', 'Each player name must be text.');
  }
  const trimmed = value.trim();
  if (!trimmed || [...trimmed].length > MAX_NAME_LENGTH || CONTROL_OR_INVISIBLE.test(trimmed)) {
    throw new AppError(400, 'INVALID_GAME', 'Each player name must be 1 to 32 normal characters.');
  }
  return trimmed;
}

function isConstraintConflict(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('UNIQUE constraint failed') || msg.includes('PRIMARY KEY constraint failed');
}

function parseWinners(raw: string | null): number[] | null {
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : null;
}

function isPlayerInGame(game: GameRow, players: PlayerRow[], accountId: string): boolean {
  if (game.mode === 'local') return game.created_by === accountId;
  return players.some((p) => !p.is_bot && p.account_id === accountId);
}

function seatForCaller(game: GameRow, players: PlayerRow[], accountId: string): number {
  if (game.mode === 'local') return game.turn_seat ?? 0;
  const row = players.find((p) => !p.is_bot && p.account_id === accountId);
  return row ? row.seat : 0;
}

function formatGame(
  game: GameRow,
  players: PlayerRow[],
  accountId: string,
  rules: GameRules<any, any, any>,
  coinsEarned: number
): PublicGame {
  const state = JSON.parse(game.state_json);
  const yourSeat = seatForCaller(game, players, accountId);
  const isPlaying = game.status === 'playing';
  const view = rules.viewFor(state, yourSeat);
  const legalMoves = isPlaying && game.turn_seat === yourSeat ? rules.legalMoves(state, yourSeat) : [];

  return {
    id: game.id,
    kind: game.kind,
    mode: game.mode,
    players: players.map((p) => ({
      seat: p.seat,
      accountId: p.is_bot ? null : p.account_id,
      isBot: p.is_bot === 1,
      displayName: p.display_name,
    })),
    moveCount: game.move_count,
    status: game.status,
    turn: isPlaying ? game.turn_seat : null,
    yourSeat,
    view,
    legalMoves,
    winners: game.status === 'finished' ? parseWinners(game.winners_json) : null,
    coinsEarned,
  };
}

async function loadGameAndPlayers(
  env: GamesEnv,
  gameId: string
): Promise<{ game: GameRow; players: PlayerRow[] } | null> {
  const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first<GameRow>();
  if (!game) return null;
  const { results } = await env.DB.prepare(
    'SELECT * FROM game_players WHERE game_id = ? ORDER BY seat ASC'
  )
    .bind(gameId)
    .all<PlayerRow>();
  return { game, players: results };
}

async function getCoinsEarnedForGame(env: GamesEnv, game: GameRow, accountId: string): Promise<number> {
  if (game.mode === 'local' || game.status !== 'finished') return 0;
  return getEarned(env, accountId, coinSource(game.id));
}

function advanceBots(
  rules: GameRules<any, any, any>,
  initialState: unknown,
  players: PlayerRow[],
  botLevel: BotLevel | null,
  startMoveNumber: number
): {
  state: unknown;
  botMoves: Array<{ number: number; seat: number; move: unknown }>;
} {
  let state = initialState;
  const botMoves: Array<{ number: number; seat: number; move: unknown }> = [];
  if (!botLevel) return { state, botMoves };

  for (let i = 0; i < MAX_BOT_CHAIN; i++) {
    const turnSeat = rules.turn(state);
    if (turnSeat === null) break;
    const player = players.find((p) => p.seat === turnSeat);
    if (!player || player.is_bot !== 1) break;

    const view = rules.viewFor(state, turnSeat);
    const legal = rules.legalMoves(state, turnSeat);
    if (legal.length === 0) break;

    // Never pass the game's own seed to botMove.
    const chosen = rules.botMove(view, legal, botLevel, freshSeed());
    state = rules.apply(state, turnSeat, chosen);
    botMoves.push({ number: startMoveNumber + botMoves.length, seat: turnSeat, move: chosen });
  }

  return { state, botMoves };
}

function buildOutcomeStatements(
  env: GamesEnv,
  gameId: string,
  mode: GameMode,
  players: PlayerRow[],
  actorAccountId: string,
  status: GameStatus,
  turnSeat: number | null,
  winners: number[] | null
): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  const key = noticeKey(gameId);

  if (status === 'finished') {
    if (mode === 'online') {
      const others = Array.from(
        new Set(
          players
            .filter((p) => !p.is_bot && p.account_id && p.account_id !== actorAccountId)
            .map((p) => p.account_id as string)
        )
      );
      if (others.length > 0) {
        statements.push(
          ...planNotice(env, { to: others, kind: 'game_over', feature: 'games', key }).statements
        );
      }
    }

    if (mode !== 'local' && winners) {
      const isTie = winners.length === players.length;
      const seen = new Set<string>();
      for (const p of players) {
        if (p.is_bot || !p.account_id || seen.has(p.account_id)) continue;
        seen.add(p.account_id);
        const won = winners.includes(p.seat);
        const amount = isTie ? 10 : won ? 15 : 10;
        statements.push(
          ...planCredit(env, { accountId: p.account_id, amount, source: coinSource(gameId) }).statements
        );
      }
    }
  } else if (status === 'playing' && mode === 'online' && turnSeat !== null) {
    const nextPlayer = players.find((p) => p.seat === turnSeat);
    if (nextPlayer && !nextPlayer.is_bot && nextPlayer.account_id && nextPlayer.account_id !== actorAccountId) {
      statements.push(
        ...planNotice(env, {
          to: [nextPlayer.account_id],
          kind: 'turn',
          feature: 'games',
          key,
        }).statements
      );
    }
  }

  return statements;
}

async function listGames(env: GamesEnv, accountId: string): Promise<Response> {
  // A local game keeps whoever started it in seat 0, so this finds those too.
  const mine = (more: string) =>
    env.DB.prepare(
      `SELECT g.* FROM game_players gp JOIN games g ON g.id = gp.game_id
       WHERE gp.account_id = ? AND ${more}`
    )
      .bind(accountId)
      .all<GameRow>();
  const [playing, over] = await Promise.all([
    mine("g.status = 'playing' ORDER BY g.updated_at DESC"),
    mine(`g.status != 'playing' ORDER BY g.updated_at DESC LIMIT ${MAX_FINISHED_LIST}`),
  ]);
  const selected = [...playing.results, ...over.results];

  if (selected.length === 0) {
    return json({ ok: true, games: [] });
  }

  // Batch player lookup safely within D1's 100-parameter limit.
  const playersByGame = new Map<string, PlayerRow[]>();
  const ids = selected.map((g) => g.id);
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const placeholders = chunk.map(() => '?').join(', ');
    const { results } = await env.DB.prepare(
      `SELECT * FROM game_players WHERE game_id IN (${placeholders}) ORDER BY game_id, seat ASC`
    )
      .bind(...chunk)
      .all<PlayerRow>();
    for (const row of results) {
      const list = playersByGame.get(row.game_id);
      if (list) list.push(row);
      else playersByGame.set(row.game_id, [row]);
    }
  }

  const formatted: PublicGame[] = [];
  for (const game of selected) {
    const rules = getRules(game.kind);
    if (!rules) continue;
    const players = playersByGame.get(game.id) ?? [];
    const coinsEarned = await getCoinsEarnedForGame(env, game, accountId);
    formatted.push(formatGame(game, players, accountId, rules, coinsEarned));
  }

  // Playing games with caller's turn first, then other playing games, then finished (newest first).
  formatted.sort((a, b) => {
    const rank = (g: PublicGame) => {
      if (g.status === 'playing' && g.turn === g.yourSeat) return 0;
      if (g.status === 'playing') return 1;
      return 2;
    };
    return rank(a) - rank(b);
  });

  return json({ ok: true, games: formatted });
}

async function createGame(request: Request, env: GamesEnv, accountId: string, displayName: string): Promise<Response> {
  const body = await readJson<Record<string, unknown>>(request);
  const { id, kind, mode } = body;

  if (!isValidGameId(id)) {
    throw new AppError(400, 'INVALID_GAME', 'That game ID is not valid.');
  }

  // Double-tap check before validating creation parameters further.
  const existing = await loadGameAndPlayers(env, id);
  if (existing) {
    if (existing.game.created_by !== accountId) {
      throw new AppError(404, 'NOT_FOUND', 'That game was not found.');
    }
    const existingRules = getRules(existing.game.kind);
    if (!existingRules) {
      throw new AppError(500, 'SERVER_ERROR', 'Something went wrong.');
    }
    const coinsEarned = await getCoinsEarnedForGame(env, existing.game, accountId);
    return json({ ok: true, game: formatGame(existing.game, existing.players, accountId, existingRules, coinsEarned) });
  }

  if (typeof kind !== 'string') {
    throw new AppError(400, 'INVALID_GAME', 'Pick a game to play.');
  }
  const rules = getRules(kind);
  if (!rules) {
    throw new AppError(400, 'INVALID_GAME', 'That game is not available.');
  }

  if (mode !== 'online' && mode !== 'bot' && mode !== 'local') {
    throw new AppError(400, 'INVALID_GAME', 'Pick online, bot, or local.');
  }

  const players: PlayerRow[] = [];
  let botLevel: BotLevel | null = null;

  if (mode === 'online') {
    const opponents = body.opponents;
    if (!Array.isArray(opponents) || opponents.length === 0) {
      throw new AppError(400, 'INVALID_GAME', 'Pick who you want to play with.');
    }
    const uniqueOpponents = new Set<string>();
    for (const opp of opponents) {
      if (typeof opp !== 'string' || opp.length === 0) {
        throw new AppError(400, 'INVALID_GAME', 'Pick valid players.');
      }
      if (opp === accountId) {
        throw new AppError(400, 'INVALID_GAME', 'You cannot play against yourself.');
      }
      if (uniqueOpponents.has(opp)) {
        throw new AppError(400, 'INVALID_GAME', 'Each opponent can only be added once.');
      }
      uniqueOpponents.add(opp);
    }

    const totalSeats = 1 + opponents.length;
    if (totalSeats < rules.minSeats || totalSeats > rules.maxSeats) {
      throw new AppError(
        400,
        'INVALID_GAME',
        `This game needs ${rules.minSeats} to ${rules.maxSeats} players.`
      );
    }

    const people = await listPeople(env);
    const peopleById = new Map(people.map((p) => [p.id, p]));
    const allowedIds = new Set(await whoHasFeature(env, 'games'));

    players.push({
      game_id: id,
      seat: 0,
      account_id: accountId,
      is_bot: 0,
      display_name: displayName,
    });

    for (let i = 0; i < opponents.length; i++) {
      const oppId = opponents[i] as string;
      const person = peopleById.get(oppId);
      if (!person || !person.isActive || !allowedIds.has(oppId)) {
        throw new AppError(409, 'PLAYER_NOT_AVAILABLE', 'That player cannot join games right now.');
      }
      players.push({
        game_id: id,
        seat: i + 1,
        account_id: person.id,
        is_bot: 0,
        display_name: person.displayName,
      });
    }
  } else if (mode === 'bot') {
    const bots = body.bots;
    const level = body.level;
    if (typeof bots !== 'number' || !Number.isInteger(bots) || bots < 1) {
      throw new AppError(400, 'INVALID_GAME', 'Pick how many bots to play.');
    }
    if (level !== 'easy' && level !== 'medium') {
      throw new AppError(400, 'INVALID_GAME', 'Pick easy or medium.');
    }
    const totalSeats = 1 + bots;
    if (totalSeats < rules.minSeats || totalSeats > rules.maxSeats) {
      throw new AppError(
        400,
        'INVALID_GAME',
        `This game needs ${rules.minSeats} to ${rules.maxSeats} players.`
      );
    }
    botLevel = level;
    players.push({
      game_id: id,
      seat: 0,
      account_id: accountId,
      is_bot: 0,
      display_name: displayName,
    });
    for (let i = 0; i < bots; i++) {
      players.push({
        game_id: id,
        seat: i + 1,
        account_id: null,
        is_bot: 1,
        display_name: bots === 1 ? 'Bot' : `Bot ${i + 1}`,
      });
    }
  } else {
    const names = body.names;
    if (!Array.isArray(names)) {
      throw new AppError(400, 'INVALID_GAME', 'Send the player names for a local game.');
    }
    if (names.length < rules.minSeats || names.length > rules.maxSeats) {
      throw new AppError(
        400,
        'INVALID_GAME',
        `This game needs ${rules.minSeats} to ${rules.maxSeats} players.`
      );
    }
    for (let i = 0; i < names.length; i++) {
      players.push({
        game_id: id,
        seat: i,
        account_id: i === 0 ? accountId : null,
        is_bot: 0,
        display_name: cleanLocalName(names[i]),
      });
    }
  }

  const now = Date.now();
  const seed = freshSeed();
  const initialState = rules.init(seed, players.length);
  const { state: finalState, botMoves } = advanceBots(rules, initialState, players, botLevel, 1);

  const outcome = rules.result(finalState);
  const status: GameStatus = outcome ? 'finished' : 'playing';
  const turnSeat = outcome ? null : rules.turn(finalState);
  const winners = outcome ? outcome.winners : null;
  const moveCount = botMoves.length;

  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO games (
        id, kind, mode, status, created_by, seed, state_json, move_count,
        turn_seat, winners_json, bot_level, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      id,
      kind,
      mode,
      status,
      accountId,
      seed,
      JSON.stringify(finalState),
      moveCount,
      turnSeat,
      winners ? JSON.stringify(winners) : null,
      botLevel,
      now,
      now
    ),
    ...players.map((p) =>
      env.DB.prepare(
        'INSERT INTO game_players (game_id, seat, account_id, is_bot, display_name) VALUES (?, ?, ?, ?, ?)'
      ).bind(id, p.seat, p.account_id, p.is_bot, p.display_name)
    ),
    ...botMoves.map((m) =>
      env.DB.prepare(
        'INSERT INTO game_moves (game_id, number, seat, account_id, move_json, created_at) VALUES (?, ?, ?, NULL, ?, ?)'
      ).bind(id, m.number, m.seat, JSON.stringify(m.move), now)
    ),
    ...buildOutcomeStatements(env, id, mode, players, accountId, status, turnSeat, winners),
  ];

  try {
    await env.DB.batch(statements);
  } catch (err) {
    if (isConstraintConflict(err)) {
      const winner = await loadGameAndPlayers(env, id);
      if (winner && winner.game.created_by === accountId) {
        const coinsEarned = await getCoinsEarnedForGame(env, winner.game, accountId);
        return json({ ok: true, game: formatGame(winner.game, winner.players, accountId, rules, coinsEarned) });
      }
      throw new AppError(404, 'NOT_FOUND', 'That game was not found.');
    }
    throw err;
  }

  const saved: GameRow = {
    id,
    kind,
    mode,
    status,
    created_by: accountId,
    seed,
    state_json: JSON.stringify(finalState),
    move_count: moveCount,
    turn_seat: turnSeat,
    winners_json: winners ? JSON.stringify(winners) : null,
    bot_level: botLevel,
    created_at: now,
    updated_at: now,
  };
  const coinsEarned = await getCoinsEarnedForGame(env, saved, accountId);
  return json({ ok: true, game: formatGame(saved, players, accountId, rules, coinsEarned) });
}

async function getGame(request: Request, env: GamesEnv, accountId: string, gameId: string): Promise<Response> {
  const loaded = await loadGameAndPlayers(env, gameId);
  if (!loaded || !isPlayerInGame(loaded.game, loaded.players, accountId)) {
    throw new AppError(404, 'NOT_FOUND', 'That game was not found.');
  }

  const afterParam = new URL(request.url).searchParams.get('after');
  if (afterParam !== null && /^\d+$/.test(afterParam)) {
    // Ending early isn't a move, so the count alone would never tell the other phone it's over.
    if (loaded.game.status === 'playing' && Number(afterParam) === loaded.game.move_count) {
      return json({ ok: true, changed: false });
    }
  }

  const rules = getRules(loaded.game.kind);
  if (!rules) throw new AppError(500, 'SERVER_ERROR', 'Something went wrong.');

  const coinsEarned = await getCoinsEarnedForGame(env, loaded.game, accountId);
  return json({
    ok: true,
    changed: true,
    game: formatGame(loaded.game, loaded.players, accountId, rules, coinsEarned),
  });
}

/**
 * Null if this move number isn't taken yet. The same move from the same person is a double tap
 * and gets the game as it is now. Anything else came too late.
 */
async function answerIfSaved(
  env: GamesEnv,
  accountId: string,
  gameId: string,
  moveNumber: number,
  moveJson: string,
  rules: GameRules<any, any, any>
): Promise<Response | null> {
  const saved = await env.DB.prepare('SELECT * FROM game_moves WHERE game_id = ? AND number = ?')
    .bind(gameId, moveNumber)
    .first<MoveRow>();
  if (!saved) return null;
  const now = await loadGameAndPlayers(env, gameId);
  if (!now || saved.account_id !== accountId || saved.move_json !== moveJson) {
    throw new AppError(409, 'GAME_MOVED_ON', 'The game already moved on.');
  }
  const coinsEarned = await getCoinsEarnedForGame(env, now.game, accountId);
  return json({ ok: true, game: formatGame(now.game, now.players, accountId, rules, coinsEarned) });
}

async function submitMove(request: Request, env: GamesEnv, accountId: string, gameId: string): Promise<Response> {
  const body = await readJson<Record<string, unknown>>(request);
  const moveNumber = body.number;
  if (typeof moveNumber !== 'number' || !Number.isInteger(moveNumber) || moveNumber < 1) {
    throw new AppError(400, 'ILLEGAL_MOVE', 'Move number must be a positive whole number.');
  }
  if (!Object.hasOwn(body, 'move')) {
    throw new AppError(400, 'ILLEGAL_MOVE', 'Missing move.');
  }
  const moveJson = JSON.stringify(body.move);
  if (moveJson.length > MAX_MOVE_JSON) {
    throw new AppError(400, 'ILLEGAL_MOVE', 'That move is not allowed.');
  }

  const loaded = await loadGameAndPlayers(env, gameId);
  if (!loaded || !isPlayerInGame(loaded.game, loaded.players, accountId)) {
    throw new AppError(404, 'NOT_FOUND', 'That game was not found.');
  }

  const rules = getRules(loaded.game.kind);
  if (!rules) throw new AppError(500, 'SERVER_ERROR', 'Something went wrong.');

  const repeat = await answerIfSaved(env, accountId, gameId, moveNumber, moveJson, rules);
  if (repeat) return repeat;

  if (loaded.game.status !== 'playing') {
    throw new AppError(409, 'GAME_OVER', 'This game is already over.');
  }

  const actingSeat =
    loaded.game.mode === 'local'
      ? (loaded.game.turn_seat as number)
      : loaded.players.find((p) => !p.is_bot && p.account_id === accountId)!.seat;

  if (loaded.game.turn_seat !== actingSeat) {
    throw new AppError(409, 'NOT_YOUR_TURN', 'Wait for your turn.');
  }

  if (moveNumber !== loaded.game.move_count + 1) {
    throw new AppError(409, 'GAME_MOVED_ON', 'The game already moved on.');
  }

  let nextState: unknown;
  try {
    nextState = rules.apply(JSON.parse(loaded.game.state_json), actingSeat, body.move);
  } catch (err) {
    // The rules throw plain Errors on purpose. Anything else is a mistake in the code, not for a kid to read.
    const message = err instanceof Error && err.name === 'Error' && err.message ? err.message : 'That move is not allowed.';
    throw new AppError(400, 'ILLEGAL_MOVE', message);
  }

  const { state: finalState, botMoves } = advanceBots(
    rules,
    nextState,
    loaded.players,
    loaded.game.bot_level,
    moveNumber + 1
  );

  const outcome = rules.result(finalState);
  const newStatus: GameStatus = outcome ? 'finished' : 'playing';
  const newTurnSeat = outcome ? null : rules.turn(finalState);
  const newWinners = outcome ? outcome.winners : null;
  const newMoveCount = moveNumber + botMoves.length;
  const now = Date.now();

  const statements: D1PreparedStatement[] = [
    // If the game moved on or was ended meanwhile, number comes out null, which the table refuses.
    // That stops the whole batch, so nobody gets coins or a dot for a move that didn't count.
    env.DB.prepare(
      `INSERT INTO game_moves (game_id, number, seat, account_id, move_json, created_at)
       SELECT id, CASE WHEN status = 'playing' AND move_count = ? THEN ? END, ?, ?, ?, ?
       FROM games WHERE id = ?`
    ).bind(loaded.game.move_count, moveNumber, actingSeat, accountId, moveJson, now, gameId),
    ...botMoves.map((m) =>
      env.DB.prepare(
        'INSERT INTO game_moves (game_id, number, seat, account_id, move_json, created_at) VALUES (?, ?, ?, NULL, ?, ?)'
      ).bind(gameId, m.number, m.seat, JSON.stringify(m.move), now)
    ),
    env.DB.prepare(
      `UPDATE games
       SET state_json = ?, move_count = ?, turn_seat = ?, status = ?, winners_json = ?, updated_at = ?
       WHERE id = ?`
    ).bind(
      JSON.stringify(finalState),
      newMoveCount,
      newTurnSeat,
      newStatus,
      newWinners ? JSON.stringify(newWinners) : null,
      now,
      gameId
    ),
    ...planReadNotice(env, accountId, noticeKey(gameId)).statements,
    ...buildOutcomeStatements(
      env,
      gameId,
      loaded.game.mode,
      loaded.players,
      accountId,
      newStatus,
      newTurnSeat,
      newWinners
    ),
  ];

  try {
    await env.DB.batch(statements);
  } catch (err) {
    const raced = await answerIfSaved(env, accountId, gameId, moveNumber, moveJson, rules);
    if (raced) return raced;
    const current = await loadGameAndPlayers(env, gameId);
    if (current && current.game.status !== 'playing') {
      throw new AppError(409, 'GAME_OVER', 'This game is already over.');
    }
    throw err;
  }

  const updatedGame: GameRow = {
    ...loaded.game,
    state_json: JSON.stringify(finalState),
    move_count: newMoveCount,
    turn_seat: newTurnSeat,
    status: newStatus,
    winners_json: newWinners ? JSON.stringify(newWinners) : null,
    updated_at: now,
  };
  const coinsEarned = await getCoinsEarnedForGame(env, updatedGame, accountId);
  return json({ ok: true, game: formatGame(updatedGame, loaded.players, accountId, rules, coinsEarned) });
}

async function endGame(env: GamesEnv, accountId: string, gameId: string): Promise<Response> {
  const loaded = await loadGameAndPlayers(env, gameId);
  if (!loaded || !isPlayerInGame(loaded.game, loaded.players, accountId)) {
    throw new AppError(404, 'NOT_FOUND', 'That game was not found.');
  }

  if (loaded.game.status !== 'playing') {
    throw new AppError(409, 'GAME_OVER', 'This game is already over.');
  }

  const rules = getRules(loaded.game.kind);
  if (!rules) throw new AppError(500, 'SERVER_ERROR', 'Something went wrong.');

  const now = Date.now();
  const results = await env.DB.batch([
    env.DB.prepare(
      `UPDATE games
       SET status = 'ended', turn_seat = NULL, winners_json = NULL, updated_at = ?
       WHERE id = ? AND status = 'playing'`
    ).bind(now, gameId),
    ...planForgetNotice(env, noticeKey(gameId)).statements,
  ]);

  if ((results[0]?.meta.changes ?? 0) === 0) {
    throw new AppError(409, 'GAME_OVER', 'This game is already over.');
  }

  const endedGame: GameRow = {
    ...loaded.game,
    status: 'ended',
    turn_seat: null,
    winners_json: null,
    updated_at: now,
  };
  return json({ ok: true, game: formatGame(endedGame, loaded.players, accountId, rules, 0) });
}

export async function routeGamesRequest(request: Request, env: GamesEnv): Promise<Response> {
  const who = await requireFeature(request, env, 'games');
  const url = new URL(request.url);
  const rawSegments = url.pathname.replace(/^\/+|\/+$/g, '').split('/');

  if (rawSegments[0] !== 'games') {
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  }

  const segments = rawSegments.slice(1);
  if (segments.some((s) => s.length === 0)) {
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  }

  const method = request.method;

  if (segments.length === 0) {
    if (method === 'GET') return listGames(env, who.id);
    if (method === 'POST') return createGame(request, env, who.id, who.displayName);
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  }

  const gameId = safeDecode(segments[0]);

  if (segments.length === 1) {
    if (method === 'GET') return getGame(request, env, who.id, gameId);
    throw new AppError(404, 'NOT_FOUND', 'Not found.');
  }

  if (segments.length === 2 && segments[1] === 'moves' && method === 'POST') {
    return submitMove(request, env, who.id, gameId);
  }

  if (segments.length === 2 && segments[1] === 'end' && method === 'POST') {
    return endGame(env, who.id, gameId);
  }

  throw new AppError(404, 'NOT_FOUND', 'Not found.');
}
