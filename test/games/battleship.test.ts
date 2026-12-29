import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { battleshipRules, FLEET } from '../../src/games/rules/battleship.js';
import type { BattleshipState, PlacedShip, ShipPlacement } from '../../src/games/rules/battleship.js';
import { createFamily } from '../shared/family.js';
import { runRulesKit } from './rules-kit.js';

const VALID_FLEET_A: ShipPlacement[] = [
  { id: 'carrier', x: 0, y: 0, dir: 'across' },
  { id: 'battleship', x: 0, y: 1, dir: 'across' }, // touching carrier is allowed
  { id: 'cruiser', x: 0, y: 2, dir: 'across' },
  { id: 'submarine', x: 0, y: 3, dir: 'across' },
  { id: 'destroyer', x: 0, y: 4, dir: 'across' },
];

const VALID_FLEET_B: ShipPlacement[] = [
  { id: 'carrier', x: 9, y: 0, dir: 'down' },
  { id: 'battleship', x: 8, y: 0, dir: 'down' },
  { id: 'cruiser', x: 7, y: 0, dir: 'down' },
  { id: 'submarine', x: 6, y: 0, dir: 'down' },
  { id: 'destroyer', x: 5, y: 0, dir: 'down' },
];

function shipCellsOf(ship: PlacedShip): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < ship.length; i++) {
    out.push(ship.dir === 'across' ? [ship.x + i, ship.y] : [ship.x, ship.y + i]);
  }
  return out;
}

/**
 * Rearranges unhit opponent ships without touching any cell the caller has already shot.
 * Used by rules-kit to verify the caller's view never leaks hidden ship positions.
 */
function moveUnhitEnemyShips(state: BattleshipState, seat: number): BattleshipState {
  const other = seat === 0 ? 1 : 0;
  const enemy = state.ships[other];
  if (!enemy) return state;

  const shotKeys = new Set(state.shots[seat].map((s) => `${s.x},${s.y}`));
  const untouched = enemy.filter((ship) => shipCellsOf(ship).every(([x, y]) => !shotKeys.has(`${x},${y}`)));
  if (untouched.length === 0) return state;

  const locked = new Set<string>(shotKeys);
  for (const ship of enemy) {
    if (!untouched.includes(ship)) {
      for (const [x, y] of shipCellsOf(ship)) locked.add(`${x},${y}`);
    }
  }

  // Place untouched ships in the first free spot that differs from their current position.
  const moved: PlacedShip[] = enemy.map((s) => ({ ...s }));
  for (const ship of untouched) {
    let placed: PlacedShip | null = null;
    for (const dir of ['across', 'down'] as const) {
      const maxX = dir === 'across' ? 10 - ship.length : 9;
      const maxY = dir === 'down' ? 10 - ship.length : 9;
      for (let y = maxY; y >= 0 && !placed; y--) {
        for (let x = maxX; x >= 0 && !placed; x--) {
          if (x === ship.x && y === ship.y && dir === ship.dir) continue;
          const cand: PlacedShip = { ...ship, x, y, dir };
          const cells = shipCellsOf(cand);
          if (cells.every(([cx, cy]) => !locked.has(`${cx},${cy}`))) {
            for (const [cx, cy] of cells) locked.add(`${cx},${cy}`);
            placed = cand;
          }
        }
      }
      if (placed) break;
    }
    if (placed) {
      const idx = moved.findIndex((s) => s.id === ship.id);
      moved[idx] = placed;
    }
  }

  const nextShips: [PlacedShip[] | null, PlacedShip[] | null] = [
    seat === 1 ? moved : state.ships[0] ? state.ships[0].map((s) => ({ ...s })) : null,
    seat === 0 ? moved : state.ships[1] ? state.ships[1].map((s) => ({ ...s })) : null,
  ];
  return { ...state, ships: nextShips };
}

runRulesKit('battleship', {
  rules: battleshipRules,
  seats: 2,
  maxMoves: 202,
  illegalMoves: [
    // Shoot during placement phase
    { shoot: [0, 0] },
    // Missing ships
    { place: VALID_FLEET_A.slice(0, 4) },
    // Overlapping ships
    {
      place: [
        { id: 'carrier', x: 0, y: 0, dir: 'across' },
        { id: 'battleship', x: 2, y: 0, dir: 'across' },
        { id: 'cruiser', x: 0, y: 2, dir: 'across' },
        { id: 'submarine', x: 0, y: 3, dir: 'across' },
        { id: 'destroyer', x: 0, y: 4, dir: 'across' },
      ],
    },
    // Hangs off board
    {
      place: [
        { id: 'carrier', x: 8, y: 0, dir: 'across' },
        { id: 'battleship', x: 0, y: 1, dir: 'across' },
        { id: 'cruiser', x: 0, y: 2, dir: 'across' },
        { id: 'submarine', x: 0, y: 3, dir: 'across' },
        { id: 'destroyer', x: 0, y: 4, dir: 'across' },
      ],
    },
    // Wrong ship size
    {
      place: [
        { id: 'carrier', x: 0, y: 0, dir: 'across', length: 4 },
        { id: 'battleship', x: 0, y: 1, dir: 'across' },
        { id: 'cruiser', x: 0, y: 2, dir: 'across' },
        { id: 'submarine', x: 0, y: 3, dir: 'across' },
        { id: 'destroyer', x: 0, y: 4, dir: 'across' },
      ],
    },
  ],
  changeHiddenFor: moveUnhitEnemyShips,
});

describe('battleship rules and engine integration', () => {
  it('refuses overlapping, off-board, wrong-size, or duplicate ships', () => {
    const start = battleshipRules.init(1, 2);

    // Overlap
    assert.throws(() =>
      battleshipRules.apply(start, 0, {
        place: [
          { id: 'carrier', x: 2, y: 2, dir: 'across' },
          { id: 'battleship', x: 4, y: 1, dir: 'down' },
          { id: 'cruiser', x: 0, y: 6, dir: 'across' },
          { id: 'submarine', x: 0, y: 7, dir: 'across' },
          { id: 'destroyer', x: 0, y: 8, dir: 'across' },
        ],
      })
    );

    // Off board down
    assert.throws(() =>
      battleshipRules.apply(start, 0, {
        place: [
          { id: 'carrier', x: 0, y: 7, dir: 'down' },
          { id: 'battleship', x: 2, y: 0, dir: 'across' },
          { id: 'cruiser', x: 2, y: 1, dir: 'across' },
          { id: 'submarine', x: 2, y: 2, dir: 'across' },
          { id: 'destroyer', x: 2, y: 3, dir: 'across' },
        ],
      })
    );

    // Wrong size
    assert.throws(() =>
      battleshipRules.apply(start, 0, {
        place: [
          { id: 'carrier', x: 0, y: 0, dir: 'across' },
          { id: 'battleship', x: 0, y: 1, dir: 'across' },
          { id: 'cruiser', x: 0, y: 2, dir: 'across' },
          { id: 'submarine', x: 0, y: 3, dir: 'across' },
          { id: 'destroyer', x: 0, y: 4, dir: 'across', length: 3 },
        ],
      })
    );

    // Duplicate ship ID
    assert.throws(() =>
      battleshipRules.apply(start, 0, {
        place: [
          { id: 'destroyer', x: 0, y: 0, dir: 'across' },
          { id: 'destroyer', x: 0, y: 1, dir: 'across' },
          { id: 'cruiser', x: 0, y: 2, dir: 'across' },
          { id: 'submarine', x: 0, y: 3, dir: 'across' },
          { id: 'battleship', x: 0, y: 4, dir: 'across' },
        ],
      })
    );

    // Touching ships are allowed
    assert.doesNotThrow(() => battleshipRules.apply(start, 0, { place: VALID_FLEET_A }));
  });

  it('gives the same suggested layout every time legalMoves is asked', () => {
    const state = battleshipRules.init(999, 2);
    const first = battleshipRules.legalMoves(state, 0);
    const second = battleshipRules.legalMoves(state, 0);
    assert.deepEqual(first, second);
    assert.equal(first.length, 1);
    assert.doesNotThrow(() => battleshipRules.apply(state, 0, first[0]));
  });

  it('keeps views identical when unhit enemy ships move around', () => {
    let state = battleshipRules.init(77, 2);
    state = battleshipRules.apply(state, 0, { place: VALID_FLEET_A });
    state = battleshipRules.apply(state, 1, { place: VALID_FLEET_B });

    // Seat 0 misses at (0, 9), seat 1 misses at (9, 9).
    state = battleshipRules.apply(state, 0, { shoot: [0, 9] });
    state = battleshipRules.apply(state, 1, { shoot: [9, 9] });

    const beforeView0 = battleshipRules.viewFor(state, 0);
    const altered: BattleshipState = {
      ...state,
      ships: [
        state.ships[0],
        [
          { id: 'carrier', x: 2, y: 2, dir: 'across', length: 5 },
          { id: 'battleship', x: 2, y: 4, dir: 'across', length: 4 },
          { id: 'cruiser', x: 2, y: 5, dir: 'across', length: 3 },
          { id: 'submarine', x: 2, y: 6, dir: 'across', length: 3 },
          { id: 'destroyer', x: 2, y: 7, dir: 'across', length: 2 },
        ],
      ],
    };
    const afterView0 = battleshipRules.viewFor(altered, 0);
    assert.deepEqual(afterView0, beforeView0);
    assert.equal((afterView0 as any).seed, undefined);
    assert.equal((afterView0 as any).ships, undefined);
    assert.equal(afterView0.sunkEnemyShips.length, 0);
    assert.equal(afterView0.enemyShipsRemaining, FLEET.length);
  });

  it('refuses shooting the same spot twice', () => {
    let state = battleshipRules.init(11, 2);
    state = battleshipRules.apply(state, 0, { place: VALID_FLEET_A });
    state = battleshipRules.apply(state, 1, { place: VALID_FLEET_B });

    state = battleshipRules.apply(state, 0, { shoot: [5, 0] }); // hits destroyer
    state = battleshipRules.apply(state, 1, { shoot: [9, 9] }); // miss
    assert.throws(() => battleshipRules.apply(state, 0, { shoot: [5, 0] }));
  });

  it('medium stays around a hit until the ship sinks, then goes back to looking', () => {
    let state = battleshipRules.init(5, 2);
    state = battleshipRules.apply(state, 0, { place: VALID_FLEET_A });
    state = battleshipRules.apply(state, 1, { place: VALID_FLEET_B });
    const bot = (seed: number) =>
      (battleshipRules.botMove(battleshipRules.viewFor(state, 0), battleshipRules.legalMoves(state, 0), 'medium', seed) as {
        shoot: [number, number];
      }).shoot;
    const shoot = (seat: number, x: number, y: number) => {
      state = battleshipRules.apply(state, seat, { shoot: [x, y] });
    };

    shoot(0, 5, 1); // one end of the destroyer
    shoot(1, 9, 9);
    for (let seed = 0; seed < 30; seed++) {
      const [x, y] = bot(seed);
      assert.equal(Math.abs(x - 5) + Math.abs(y - 1), 1);
    }
    shoot(0, 5, 0);
    assert.deepEqual(state.lastShot, { by: 0, x: 5, y: 0, hit: true, sunkId: 'destroyer' });
    shoot(1, 8, 9);
    const spots = new Set(Array.from({ length: 30 }, (_, seed) => bot(seed).join()));
    assert.ok(spots.size > 10);
  });

  it('plays through /games routes, hides enemy ships, and detects a win', async () => {
    const { send } = await createFamily();
    const created = await send('kid1', 'POST /games', {
      id: 'bs-online-1',
      kind: 'battleship',
      mode: 'online',
      opponents: ['kid2'],
    });
    assert.equal(created.status, 200);
    assert.equal(created.game.view.phase, 'place');

    // Move 1: kid1 places fleet A
    const p1 = await send('kid1', 'POST /games/bs-online-1/moves', {
      number: 1,
      move: { place: VALID_FLEET_A },
    });
    assert.equal(p1.status, 200);
    assert.equal(p1.game.view.phase, 'place');

    // Move 2: kid2 places fleet B
    const p2 = await send('kid2', 'POST /games/bs-online-1/moves', {
      number: 2,
      move: { place: VALID_FLEET_B },
    });
    assert.equal(p2.status, 200);
    assert.equal(p2.game.view.phase, 'play');

    // Kid1 cannot see kid2's unsunk ship positions
    const k1 = await send('kid1', 'GET /games/bs-online-1');
    assert.equal(k1.game.view.enemyPlaced, true);
    assert.deepEqual(k1.game.view.sunkEnemyShips, []);
    assert.equal(k1.game.view.seed, undefined);
    assert.equal(k1.game.view.ships, undefined);

    // Sink all 17 cells of kid2's fleet B while kid2 misses along row 9.
    const targets: Array<[number, number]> = [];
    for (const ship of VALID_FLEET_B) {
      const length = FLEET.find((f) => f.id === ship.id)!.length;
      for (let i = 0; i < length; i++) {
        targets.push(ship.dir === 'across' ? [ship.x + i, ship.y] : [ship.x, ship.y + i]);
      }
    }

    let moveNum = 3;
    let lastReply: Record<string, any> = {};
    for (let i = 0; i < targets.length; i++) {
      lastReply = await send('kid1', 'POST /games/bs-online-1/moves', {
        number: moveNum++,
        move: { shoot: targets[i] },
      });
      assert.equal(lastReply.status, 200);
      if (i < targets.length - 1) {
        const missX = i % 10;
        const missY = 9 - Math.floor(i / 10);
        const k2Move = await send('kid2', 'POST /games/bs-online-1/moves', {
          number: moveNum++,
          move: { shoot: [missX, missY] },
        });
        assert.equal(k2Move.status, 200);
      }
    }

    assert.equal(lastReply.game.status, 'finished');
    assert.deepEqual(lastReply.game.winners, [0]);
    assert.equal(lastReply.game.view.sunkEnemyShips.length, 5);
    assert.equal(lastReply.game.view.enemyShipsRemaining, 0);
  });
});
