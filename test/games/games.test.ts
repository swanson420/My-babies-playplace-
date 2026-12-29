import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { connect4Rules } from '../../src/games/rules/connect4.js';
import { createFamily } from '../shared/family.js';
import { runRulesKit } from './rules-kit.js';

runRulesKit('connect4', {
  rules: connect4Rules,
  seats: 2,
  maxMoves: 42,
  illegalMoves: [{ col: -1 }, { col: 7 }, { col: 1.5 }, {} as { col: number }],
  // Connect Four has no hidden state; verify returning a fresh clone keeps views equal.
  changeHiddenFor: (state) => ({
    ...state,
    cells: state.cells.slice(),
    winners: state.winners ? state.winners.slice() : null,
  }),
});

async function playSequence(
  send: (who: string | null, route: string, body?: unknown) => Promise<Record<string, any> & { status: number }>,
  gameId: string,
  cols: number[],
  players: [string, string] = ['kid1', 'kid2']
) {
  let last: Record<string, any> & { status: number } = { status: 0 };
  for (let i = 0; i < cols.length; i++) {
    const who = players[i % 2];
    last = await send(who, `POST /games/${gameId}/moves`, { number: i + 1, move: { col: cols[i] } });
    assert.equal(last.status, 200);
  }
  return last;
}

describe('games engine and connect4', () => {
  it('lets kid1 and kid2 finish an online game and pays both once', async () => {
    const { send } = await createFamily();
    const before1 = (await send('kid1', 'GET /coins/me')).balance;
    const before2 = (await send('kid2', 'GET /coins/me')).balance;

    const created = await send('kid1', 'POST /games', {
      id: 'g-online-1',
      kind: 'connect4',
      mode: 'online',
      opponents: ['kid2'],
    });
    assert.equal(created.status, 200);
    assert.equal(created.game.seed, undefined);
    assert.equal(created.game.state, undefined);

    // Vertical win for kid1 in col 0.
    const finished = await playSequence(send, 'g-online-1', [0, 1, 0, 1, 0, 1, 0]);
    assert.equal(finished.game.status, 'finished');
    assert.deepEqual(finished.game.winners, [0]);
    assert.equal(finished.game.coinsEarned, 15);

    // Kid2 checks game and sees 10 coins earned.
    const kid2View = await send('kid2', 'GET /games/g-online-1');
    assert.equal(kid2View.status, 200);
    assert.equal(kid2View.changed, true);
    assert.equal(kid2View.game.coinsEarned, 10);

    // Double-tap winning move returns ok without double paying.
    const repeat = await send('kid1', 'POST /games/g-online-1/moves', { number: 7, move: { col: 0 } });
    assert.equal(repeat.status, 200);

    assert.equal((await send('kid1', 'GET /coins/me')).balance, before1 + 15);
    assert.equal((await send('kid2', 'GET /coins/me')).balance, before2 + 10);
  });

  it('saves only one move when two are sent at the same moment', async () => {
    const { send } = await createFamily();
    await send('kid1', 'POST /games', {
      id: 'g-race-1',
      kind: 'connect4',
      mode: 'online',
      opponents: ['kid2'],
    });

    const [a, b] = await Promise.all([
      send('kid1', 'POST /games/g-race-1/moves', { number: 1, move: { col: 0 } }),
      send('kid1', 'POST /games/g-race-1/moves', { number: 1, move: { col: 1 } }),
    ]);

    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal(a.status === 409 ? a.code : b.code, 'GAME_MOVED_ON');
    const board = (await send('kid2', 'GET /games/g-race-1')).game;
    assert.equal(board.moveCount, 1);

    const moved = await send('kid2', 'POST /games/g-race-1/moves', { number: 1, move: { col: 2 } });
    assert.equal(moved.status, 409);
    assert.equal(moved.code, 'GAME_MOVED_ON');
  });

  it('pays nobody for a local game or ending early', async () => {
    const { send } = await createFamily();
    const before = (await send('kid1', 'GET /coins/me')).balance;

    // Local game won by player 0.
    await send('kid1', 'POST /games', {
      id: 'g-local-1',
      kind: 'connect4',
      mode: 'local',
      names: ['Alice', 'Bob'],
    });
    const localDone = await playSequence(send, 'g-local-1', [0, 1, 0, 1, 0, 1, 0], ['kid1', 'kid1']);
    assert.equal(localDone.game.status, 'finished');
    assert.equal(localDone.game.coinsEarned, 0);
    assert.equal((await send('kid1', 'GET /coins/me')).balance, before);

    // Online game ended early.
    await send('kid1', 'POST /games', {
      id: 'g-end-1',
      kind: 'connect4',
      mode: 'online',
      opponents: ['kid2'],
    });
    const ended = await send('kid1', 'POST /games/g-end-1/end');
    assert.equal(ended.status, 200);
    assert.equal(ended.game.status, 'ended');
    assert.equal(ended.game.coinsEarned, 0);
    assert.equal((await send('kid1', 'GET /coins/me')).balance, before);
  });

  it('blocks kid3 from seeing or moving in a game they are not in', async () => {
    const { send } = await createFamily();
    await send('kid1', 'POST /games', {
      id: 'g-private-1',
      kind: 'connect4',
      mode: 'online',
      opponents: ['kid2'],
    });

    const see = await send('kid3', 'GET /games/g-private-1');
    assert.equal(see.status, 404);
    assert.equal(see.code, 'NOT_FOUND');

    const move = await send('kid3', 'POST /games/g-private-1/moves', { number: 1, move: { col: 0 } });
    assert.equal(move.status, 404);
    assert.equal(move.code, 'NOT_FOUND');
  });

  it('detects Connect Four wins across, down, both diagonals, and a full-board tie', () => {
    const play = (cols: number[]) => {
      let state = connect4Rules.init(1, 2);
      for (const col of cols) {
        state = connect4Rules.apply(state, connect4Rules.turn(state)!, { col });
      }
      return connect4Rules.result(state);
    };

    // Across (horizontal)
    assert.deepEqual(play([0, 0, 1, 1, 2, 2, 3]), { winners: [0] });
    // Down (vertical)
    assert.deepEqual(play([0, 1, 0, 1, 0, 1, 0]), { winners: [0] });
    // Diagonal up-right (/)
    assert.deepEqual(play([0, 1, 1, 2, 2, 3, 2, 3, 3, 5, 3]), { winners: [0] });
    // Diagonal down-right (\)
    assert.deepEqual(play([3, 2, 2, 1, 1, 0, 1, 0, 0, 5, 0]), { winners: [0] });

    // Verified balanced 6x7 tie board (21 of seat 0, 21 of seat 1, no 4-in-a-row).
    const targetRows = [
      [0, 1, 0, 1, 0, 1, 0],
      [0, 1, 0, 1, 0, 1, 0],
      [0, 1, 0, 1, 0, 1, 0],
      [1, 0, 1, 0, 1, 0, 1],
      [1, 0, 1, 0, 1, 0, 1],
      [1, 0, 1, 0, 1, 0, 1],
    ];
    const cells = targetRows.flat();
    // Remove top piece in col 6 (seat 1) and apply it as the 42nd move.
    const lastSeat = cells[6];
    cells[6] = -1;
    const preTieState = {
      cells,
      turn: lastSeat,
      winners: null,
      moves: 41,
      lastMove: null,
      winningCells: null,
    };
    const tieState = connect4Rules.apply(preTieState, lastSeat, { col: 6 });
    assert.deepEqual(connect4Rules.result(tieState), { winners: [0, 1] });
  });

  it('counts the same move sent twice at once as one', async () => {
    const { send } = await createFamily();
    await send('kid1', 'POST /games', { id: 'twice', kind: 'connect4', mode: 'bot', bots: 1, level: 'medium' });
    const tap = () => send('kid1', 'POST /games/twice/moves', { number: 1, move: { col: 3 } });
    const both = await Promise.all([tap(), tap()]);
    assert.deepEqual(both.map((r) => r.status), [200, 200]);
    assert.deepEqual(both.map((r) => r.game.moveCount), [2, 2]);
    assert.equal((await tap()).game.moveCount, 2);
  });

  it('pays nobody when the game is ended just before the winning move saves', async () => {
    const { env, send } = await createFamily();
    await send('kid1', 'POST /games', { id: 'cut', kind: 'connect4', mode: 'online', opponents: ['kid2'] });
    await playSequence(send, 'cut', [0, 1, 0, 1, 0, 1]);
    const before = (await send('kid1', 'GET /coins/me')).balance;

    const batch = env.DB.batch.bind(env.DB);
    env.DB.batch = (async (list: never[]) => {
      env.DB.batch = batch;
      assert.equal((await send('kid2', 'POST /games/cut/end')).status, 200);
      return batch(list);
    }) as typeof env.DB.batch;
    const late = await send('kid1', 'POST /games/cut/moves', { number: 7, move: { col: 0 } });
    assert.equal(late.code, 'GAME_OVER');
    assert.equal((await send('kid1', 'GET /coins/me')).balance, before);
    assert.equal((await send('kid2', 'GET /notices')).dots.games, 0);
  });

  it('tells the other phone when a game is ended early, and lists their turn first', async () => {
    const { send } = await createFamily();
    for (const id of ['one', 'two']) {
      await send('kid1', 'POST /games', { id, kind: 'connect4', mode: 'online', opponents: ['kid2'] });
    }
    await send('kid1', 'POST /games/one/moves', { number: 1, move: { col: 0 } });
    assert.equal((await send('kid2', 'GET /notices')).dots.games, 1);
    assert.deepEqual((await send('kid1', 'GET /games')).games.map((g: any) => g.id), ['two', 'one']);
    assert.deepEqual((await send('kid2', 'GET /games')).games.map((g: any) => g.id), ['one', 'two']);

    assert.equal((await send('kid2', 'GET /games/one?after=1')).changed, false);
    await send('kid1', 'POST /games/one/end');
    const news = await send('kid2', 'GET /games/one?after=1');
    assert.equal(news.changed, true);
    assert.equal(news.game.status, 'ended');
    assert.equal((await send('kid2', 'GET /notices')).dots.games, 0);
    assert.deepEqual((await send('kid2', 'GET /games')).games.map((g: any) => g.id), ['two', 'one']);
  });
});
